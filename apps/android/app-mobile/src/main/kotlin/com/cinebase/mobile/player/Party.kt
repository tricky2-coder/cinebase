package com.cinebase.mobile.player

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.ApiException
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.AppEnv
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.math.abs
import kotlin.random.Random

/** The way into a watch party from outside the player. */
object Party {
    /** The party that the player about to open belongs to. */
    private var invite: Pair<TitleRef, String>? = null

    /** The code in an invite link or typed by hand, null when it can't be one. */
    fun code(text: String): String? = partyCode(text)

    /** Opens the player where the party is. [code] is an invite link or a bare code; problems are said in a short message. */
    fun join(app: AppEnv, code: String) {
        val c = partyCode(code) ?: return app.say("That isn’t an invite link or code.")
        app.container.appScope.launch {
            val answer = try { Result.success(app.container.api.party(c)) } catch (e: CancellationException) { throw e } catch (e: Exception) { Result.failure(e) }
            withContext(Dispatchers.Main) {
                val at = answer.getOrElse {
                    return@withContext app.say(if ((it as? ApiException)?.status == 404) "This watch party has ended." else it.friendly())
                }
                val ref = TitleRef.fromHref(at.path) ?: return@withContext app.say("The app can’t open that watch party.")
                invite = ref to c
                app.nav.play(ref, at.season?.takeIf { it > 0 }, at.episode?.takeIf { it > 0 })
            }
        }
    }

    internal fun take(ref: TitleRef): String? = invite?.takeIf { it.first == ref }?.second.also { if (it != null) invite = null }
}

/** What a party needs to know from the player and tells it to do. Positions in seconds. */
interface PartyPlayer {
    val href: String?
    val isAnime: Boolean
    /** Season and episode as every party names them: films 0/0, anime season 1. */
    val place: Pair<Int, Int>
    /** Looking for a stream, or playing one. */
    val follows: Boolean
    val isReady: Boolean
    val at: Double
    val length: Double
    /** Wants to play (it may still be loading). */
    val isOn: Boolean
    /** The picture really moves. */
    val isMoving: Boolean
    val speed: Float
    fun setOn(on: Boolean)
    fun jump(to: Double)
    fun goTo(season: Int, episode: Int)
}

/**
 * Watching together, the same parties as on the website: what this viewer does goes to the server, where the party is comes
 * back, and the player follows. Runs on the main thread.
 */
class PartySession(private val player: PartyPlayer, private val api: CineApi, private val scope: CoroutineScope, private val lasting: CoroutineScope) {
    private enum class Kind { PLAY, PAUSE, SEEK, EPISODE }
    private class Act(val kind: Kind, val season: Int, val episode: Int, val pos: Double, val playing: Boolean, val at: Long)

    var code by mutableStateOf<String?>(null); private set
    var people by mutableStateOf<List<PartyPerson>>(emptyList()); private set
    var isMine by mutableStateOf(false); private set
    var notice by mutableStateOf<String?>(null); private set
    /** "Waiting for Ann…" */
    var waitingFor by mutableStateOf<String?>(null); private set

    val id = Random.nextBytes(12).joinToString("") { "%02x".format(it) }
    val isOn: Boolean get() = code != null
    val place: Pair<Int, Int>? get() = state?.let { it.s to it.e }
    /** Where everybody is right now, in seconds. */
    val target: Double get() = state?.let { partyTarget(it.pos, it.playing, it.waiting, now() - heardAt) } ?: 0.0

    private var state: PartyState? = null
    private var heardAt = 0L
    /** Something this viewer did that the server does not know yet. */
    private var act: Act? = null
    private var talking: Job? = null
    private var looking: Job? = null
    private var clearing: Job? = null
    private var lost = 0
    // The player at the last look, to notice what the viewer does with it
    private var seenAt = 0L
    private var seenPos = 0.0
    private var wasOn = false
    private var movedAt = 0L
    private var jumpedAt = 0L
    /** The player has caught up: from here on a change in it is the viewer's doing. */
    private var settled = false

    /** The app is in the background: its pause is nobody pressing pause, and nobody waits for it. */
    var away = false
        set(v) { field = v; settled = false; seenAt = 0 }

    private fun now() = SystemClock.elapsedRealtime()

    suspend fun start() {
        val href = player.href ?: return
        val (s, e) = player.place
        val pos = player.at
        enter(api.startParty(href, s, e, pos), PartyState(s = s, e = e, pos = pos, mine = true), now())
    }

    suspend fun join(c: String) {
        val from = now()
        val s = api.syncParty(c, buildJsonObject { put("id", id); put("follow", true) })
        enter(c, s, (from + now()) / 2)
    }

    private fun enter(c: String, s: PartyState, at: Long) {
        stopJobs()
        code = c; heardAt = at; people = s.people; isMine = s.mine
        act = null; lost = 0; settled = false; seenAt = 0
        set(s)
        talking = scope.launch {
            while (isActive) {
                val until = now() + (checkIn() ?: break)
                while (now() < until && act == null) delay(120)
            }
        }
        looking = scope.launch { while (isActive) { look(); delay(250) } }
    }

    fun leave() {
        val c = code ?: return
        over()
        lasting.launch { runCatching { api.leaveParty(c, id) } }
    }

    fun endForAll() {
        val c = code ?: return
        scope.launch {
            try { api.endParty(c); if (code == c) over("The watch party has ended.") }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { say(e.friendly()) }
        }
    }

    private fun stopJobs() { talking?.cancel(); looking?.cancel() }

    private fun over(text: String? = null) {
        code = null; state = null; act = null; people = emptyList(); isMine = false; waitingFor = null
        if (text != null) say(text)
        stopJobs()
    }

    fun say(text: String) {
        notice = text
        clearing?.cancel()
        clearing = scope.launch { delay(3_500); notice = null }
    }

    private fun set(s: PartyState) {
        state = s
        waitingFor = if (!s.playing || !s.waiting) null
        else s.people.filter { it.follow && !it.ready && it.id != id }.map { it.name }.takeIf { it.isNotEmpty() }?.let { "Waiting for ${it.joinToString(", ")}…" }
    }

    // ---------------------------------------------------------------- checking in

    /** Milliseconds until the next time, or null when the party is over. */
    private suspend fun checkIn(): Long? {
        val into = code ?: return null
        val rev = state?.rev ?: return null
        val sent = act
        val from = now()
        val body = buildJsonObject {
            put("id", id)
            put("follow", player.follows && !away)
            put("ready", if (player.isReady && !away) JsonPrimitive(rev) else JsonNull)
            if (sent != null) put("act", buildJsonObject {
                put("type", sent.kind.name.lowercase()); put("s", sent.season); put("e", sent.episode); put("playing", sent.playing)
                put("pos", sent.pos + if (sent.playing && sent.kind != Kind.EPISODE) (from - sent.at) / 1000.0 else 0.0)
            })
        }
        try {
            val new = api.syncParty(into, body)
            if (code != into) return null
            lost = 0
            // The viewer did something else meanwhile: that goes first
            if (act === sent) { act = null; heard(new, (from + now()) / 2) }
            return if (new.waiting) 1_000 else if (new.people.size > 1) 2_000 else 4_000
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (code != into) return null
            if (e is ApiException && e.status in setOf(403, 404, 409)) { over(e.body.error); return null }
            if (++lost == 3) say("No connection to the watch party. Trying again…")
            return 3_000
        }
    }

    private fun heard(new: PartyState, at: Long) {
        val old = state ?: return
        val byOther = new.rev != old.rev && new.by != id
        set(new); heardAt = at
        if (new.waiting != old.waiting || byOther) settled = false
        val who = new.name
        if (byOther && who != null) when (new.act) {
            "pause" -> say("$who paused")
            "play" -> say("$who pressed play")
            "seek" -> say("$who jumped to ${clock((new.pos * 1000).toLong())}")
            "episode" -> say("$who started ${if (player.isAnime) "" else "season ${new.s}, "}episode ${new.e}")
        }
        if (people.isNotEmpty()) {
            val came = new.people.filter { p -> p.id != id && people.none { it.id == p.id } }
            val gone = people.filter { p -> p.id != id && new.people.none { it.id == p.id } }
            if (came.isNotEmpty()) say("${came.joinToString(", ") { it.name }} joined")
            else if (gone.isNotEmpty()) say("${gone.joinToString(", ") { it.name }} left")
        }
        people = new.people
        isMine = new.mine
        if (player.place != new.s to new.e) { settled = false; if (!away) player.goTo(new.s, new.e) } else if (!settled) follow()
    }

    // ---------------------------------------------------------------- the player

    private fun follow() {
        val s = state ?: return
        if (away || !player.isReady || player.place != s.s to s.e) return
        val want = s.playing && !s.waiting
        val t = target
        if (abs(player.at - t) > 1 && now() - movedAt > 1_200 && (player.length <= 0 || t < player.length - 1)) move(t)
        if (want != player.isOn) player.setOn(want)
        wasOn = want
        settled = !s.waiting
    }

    private fun move(to: Double) { movedAt = now(); jumpedAt = 0; player.jump(to) }

    /** Four times a second: did the viewer do something, or did the video fall behind? */
    private fun look() {
        val s = state
        if (s == null || away || !player.isReady) { seenAt = 0; return }
        if (player.place != s.s to s.e) { seenAt = 0; return }
        val now = now(); val at = player.at; val on = player.isOn
        val before = seenAt; val from = seenPos
        seenAt = now; seenPos = at
        if (!settled || s.waiting || before == 0L) return follow()
        if (now - movedAt < 1_500) return
        // Several jumps in a row: only where they end counts
        if (hasJumped(from, at, now - before, player.speed)) { jumpedAt = now; return }
        if (jumpedAt > 0) {
            if (now - jumpedAt < 500) return
            jumpedAt = 0; wasOn = on
            return report(Kind.SEEK, at, on)
        }
        val atEnd = player.length > 60 && at > player.length - 3
        if (on != wasOn && !atEnd) { wasOn = on; return report(if (on) Kind.PLAY else Kind.PAUSE, at, on) }
        if (on && player.isMoving && abs(at - target) > 2 && now - movedAt > 6_000 && (player.length <= 0 || target < player.length - 5)) move(target)
    }

    private fun report(kind: Kind, pos: Double, playing: Boolean) {
        val (s, e) = player.place
        state?.let { set(it.copy(s = s, e = e, pos = pos, playing = playing, waiting = kind == Kind.EPISODE)) }
        heardAt = now()
        act = Act(kind, s, e, pos, playing, now())
    }

    /** The viewer went to another episode, or it started by itself. */
    fun episodeChanged() {
        val s = state ?: return
        if (player.place == s.s to s.e) return
        settled = false
        report(Kind.EPISODE, 0.0, true)
    }

    /** The player has a stream and stands still. */
    fun loaded() { settled = false; seenAt = 0; movedAt = 0; follow() }
}
