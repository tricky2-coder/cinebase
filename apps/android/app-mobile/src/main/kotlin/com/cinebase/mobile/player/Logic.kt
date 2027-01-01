package com.cinebase.mobile.player

import com.cinebase.core.network.ApiException
import com.cinebase.core.player.ResolvedStream
import com.cinebase.mobile.ui.friendly
import java.net.SocketTimeoutException
import java.util.Locale

/** 65_000 -> "1:05", 3_725_000 -> "1:02:05". */
fun clock(ms: Long): String {
    val t = (ms.coerceAtLeast(0)) / 1000
    val h = t / 3600
    val m = t / 60 % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, t % 60) else String.format(Locale.US, "%d:%02d", m, t % 60)
}

/** For TalkBack: "1 hour 2 minutes 5 seconds". */
fun spoken(ms: Long): String {
    val t = ms.coerceAtLeast(0) / 1000
    fun part(n: Long, word: String) = if (n > 0) "$n $word${if (n == 1L) "" else "s"}" else null
    return listOfNotNull(part(t / 3600, "hour"), part(t / 60 % 60, "minute"), part(t % 60, "second")).joinToString(" ").ifEmpty { "0 seconds" }
}

enum class Side { LEFT, CENTRE, RIGHT }

/** Two quick taps on a side jump 10 s; every further tap there adds 10 more. */
class Taps(private val doubleMs: Long = 280, private val keepMs: Long = 700, private val step: Int = 10) {
    private var last = Long.MIN_VALUE / 2
    private var lastSide = Side.CENTRE
    private var total = 0

    /** Seconds jumped so far (negative = back), or 0 when this may still be a single tap. */
    fun tap(side: Side, now: Long): Int {
        val since = now - last
        total = when {
            side == Side.CENTRE || side != lastSide -> 0
            total > 0 && since <= keepMs -> total + step
            since <= doubleMs -> step
            else -> 0
        }
        last = now
        lastSide = side
        return if (side == Side.LEFT) -total else total
    }
}

/** Where to go on: not for the first seconds, and from the start again when it was (nearly) over. */
fun resumeAt(savedSeconds: Double?, durationSeconds: Double?): Long {
    val t = savedSeconds ?: return 0
    val d = durationSeconds ?: 0.0
    return if (t <= 5 || (d > 0 && t > d - 20)) 0 else (t * 1000).toLong()
}

/** What to say when asking for streams failed; null = the server looked and has none. */
fun streamTrouble(e: Exception): String? = when {
    e !is ApiException -> if (e is SocketTimeoutException) SLOW else e.friendly()
    // Its own answer. A 502 without this code comes from something in between
    e.status == 502 && e.code == "upstream_unavailable" -> null
    e.status == 503 -> "The stream service is busy. Please try again in a minute."
    e.status == 502 || e.status == 504 -> SLOW
    else -> e.friendly()
}
const val SLOW = "The server took too long to find a stream. Please try again."

private const val CARD_MS = 10_000L

/** From when the next episode is offered: the credits if they run to the end, else the last 10 seconds. */
fun cardFrom(durationMs: Long, credits: SkipMarker?): Long {
    val last = (durationMs - CARD_MS).coerceAtLeast(0)
    if (credits == null) return last
    val start = (credits.start * 1000).toLong()
    val toTheEnd = durationMs - credits.end * 1000 < 20_000
    return if (toTheEnd && start > durationMs / 2) minOf(start, last) else last
}

/** When the next episode starts by itself, given when that was going to be ([before], null = the card just appeared). */
fun cardUntil(positionMs: Long, durationMs: Long, before: Long?): Long =
    if (before == null || before - positionMs > CARD_MS) minOf(positionMs + CARD_MS, durationMs) else before

fun secondsLeft(untilMs: Long, positionMs: Long): Int = ((untilMs - positionMs).coerceAtLeast(0) + 999).div(1000).toInt()

/** The intro, recap or credits running at [positionMs]. */
fun List<SkipMarker>.at(positionMs: Long): SkipMarker? = firstOrNull { positionMs >= it.start * 1000 && positionMs < it.end * 1000 - 1000 }

// ---------------------------------------------------------------- watch party

private val CODE = Regex("[a-z2-9]{10}")
private val LINK = Regex("party/([a-z2-9]{10})(?![a-z0-9])")

/** The code in an invite link, or a code typed by hand. */
fun partyCode(text: String): String? {
    val t = text.trim().lowercase(Locale.ROOT)
    return LINK.find(t)?.groupValues?.get(1) ?: t.takeIf(CODE::matches)
}

/** Where everybody is now: [pos] was right [sinceMs] ago. */
fun partyTarget(pos: Double, playing: Boolean, waiting: Boolean, sinceMs: Long): Double =
    pos + if (playing && !waiting) sinceMs.coerceAtLeast(0) / 1000.0 else 0.0

/** True when the player is somewhere it could not have reached by just playing for [passedMs]. */
fun hasJumped(before: Double, now: Double, passedMs: Long, speed: Float): Boolean =
    now > before + passedMs / 1000.0 * maxOf(1f, speed) + 1.5 || now < before - 1.5

// ---------------------------------------------------------------- audio & quality selection

data class SourceAudioOption(
    val key: String,
    val label: String,
    val language: String? = null,
    val candidate: ResolvedStream,
)

data class VideoTrackInfo(
    val id: String,
    val height: Int,
    val bitrate: Int = 0,
    val chosen: Boolean = false,
)

data class QualityOption(
    val id: String,
    val label: String,
    val height: Int? = null,
    val chosen: Boolean = false,
    val sourceCandidate: ResolvedStream? = null,
    val trackId: String? = null,
) {
    companion object {
        const val AUTO_ID = "auto"
        val AUTO = QualityOption(id = AUTO_ID, label = "Auto", height = null, chosen = true)
    }
}

private val LANGUAGE_TAG = Regex("^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$")
private val QUALITY_HEIGHT = Regex("(?<!\\d)(\\d{3,4})p?(?!\\d)", RegexOption.IGNORE_CASE)

fun formatLanguageLabel(raw: String): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return trimmed
    if (!LANGUAGE_TAG.matches(trimmed)) return trimmed
    val display = Locale.forLanguageTag(trimmed).getDisplayLanguage(Locale.ENGLISH)
    return display.takeIf { it.isNotBlank() && !it.equals(trimmed, ignoreCase = true) && !it.equals("und", ignoreCase = true) }
        ?: trimmed.uppercase(Locale.US)
}

fun streamAudioKey(stream: ResolvedStream): String? =
    (stream.language ?: stream.preferredAudio ?: stream.audioLabel)
        ?.trim()
        ?.lowercase(Locale.ROOT)
        ?.takeIf { it.isNotEmpty() }

fun streamAudioLabel(stream: ResolvedStream): String? =
    stream.audioLabel?.takeIf { it.isNotBlank() }
        ?: stream.preferredAudio?.takeIf { it.isNotBlank() }?.let(::formatLanguageLabel)
        ?: stream.language?.takeIf { it.isNotBlank() }?.let(::formatLanguageLabel)

fun streamAudioMatches(stream: ResolvedStream, wanted: String?): Boolean {
    val target = wanted?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() } ?: return false
    return sequenceOf(
        streamAudioKey(stream),
        stream.language?.trim()?.lowercase(Locale.ROOT),
        stream.preferredAudio?.trim()?.lowercase(Locale.ROOT),
        stream.audioLabel?.trim()?.lowercase(Locale.ROOT),
        streamAudioLabel(stream)?.trim()?.lowercase(Locale.ROOT),
    ).any { it == target }
}

fun parseQualityHeight(raw: String?): Int? {
    val text = raw?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() } ?: return null
    if (text == "4k" || text == "uhd") return 2160
    if (text == "fhd") return 1080
    if (text == "hd") return 720
    if (text == "sd") return 480
    return QUALITY_HEIGHT.find(text)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it in 144..4320 }
}

fun qualityKey(raw: String?): String? {
    val text = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    if (text.equals("auto", ignoreCase = true)) return null
    return parseQualityHeight(text)?.let { "${it}p" } ?: text.lowercase(Locale.ROOT)
}

fun qualityMatches(a: String?, b: String?): Boolean {
    val ka = qualityKey(a) ?: return false
    val kb = qualityKey(b) ?: return false
    return ka == kb
}

fun prioritizeCandidates(
    all: List<ResolvedStream>,
    preferredAudioLang: String? = null,
    preferredQuality: String? = null,
): List<ResolvedStream> {
    if (all.size <= 1 || (preferredAudioLang.isNullOrBlank() && preferredQuality.isNullOrBlank())) return all
    return all.sortedByDescending { stream ->
        var score = 0
        if (streamAudioMatches(stream, preferredAudioLang)) score += 2
        if (qualityMatches(stream.quality, preferredQuality)) score += 1
        score
    }
}

fun buildSourceAudios(
    candidates: List<ResolvedStream>,
    preferredQuality: String? = null,
): List<SourceAudioOption> {
    val grouped = LinkedHashMap<String, MutableList<ResolvedStream>>()
    for (c in candidates) {
        val key = streamAudioKey(c) ?: continue
        grouped.getOrPut(key) { mutableListOf() }.add(c)
    }
    return grouped.map { (key, list) ->
        val best = if (!preferredQuality.isNullOrBlank()) {
            list.firstOrNull { qualityMatches(it.quality, preferredQuality) } ?: list.first()
        } else list.first()
        val label = streamAudioLabel(best) ?: formatLanguageLabel(key)
        val lang = best.language?.takeIf { it.isNotBlank() }
        SourceAudioOption(key = key, label = label, language = lang, candidate = best)
    }
}

fun buildQualities(
    embedded: List<VideoTrackInfo>,
    candidates: List<ResolvedStream>,
    preferredQuality: String?,
    activeAudioKey: String? = null,
): List<QualityOption> {
    val options = mutableListOf<QualityOption>()
    val embeddedHeights = mutableSetOf<Int>()

    embedded
        .filter { it.height > 0 }
        .groupBy { it.height }
        .forEach { (height, tracks) ->
            val picked = tracks.firstOrNull { it.chosen } ?: tracks.maxByOrNull { it.bitrate } ?: tracks.first()
            embeddedHeights += height
            options += QualityOption(
                id = "track:${picked.id}",
                label = "${height}p",
                height = height,
                trackId = picked.id,
            )
        }

    val byQuality = LinkedHashMap<String, MutableList<ResolvedStream>>()
    for (c in candidates) {
        val q = c.quality?.takeIf { it.isNotBlank() && !it.equals("auto", ignoreCase = true) } ?: continue
        val h = parseQualityHeight(q)
        if (h != null && h in embeddedHeights) continue
        val key = h?.let { "${it}p" } ?: q.trim().lowercase(Locale.ROOT)
        byQuality.getOrPut(key) { mutableListOf() }.add(c)
    }
    byQuality.forEach { (key, list) ->
        val picked = if (!activeAudioKey.isNullOrBlank()) {
            list.firstOrNull { streamAudioMatches(it, activeAudioKey) } ?: list.first()
        } else list.first()
        val height = parseQualityHeight(picked.quality)
        val label = height?.let { "${it}p" } ?: picked.quality!!.trim()
        options += QualityOption(
            id = "source:$key",
            label = label,
            height = height,
            sourceCandidate = picked,
        )
    }

    options.sortWith(compareByDescending<QualityOption> { it.height ?: -1 }.thenBy { it.label })

    val targetKey = qualityKey(preferredQuality)
    val matchedId = targetKey?.let { key ->
        options.firstOrNull { qualityMatches(it.label, key) }?.id
    }
    val autoOption = QualityOption.AUTO.copy(chosen = matchedId == null)
    return listOf(autoOption) + options.map { it.copy(chosen = it.id == matchedId) }
}
