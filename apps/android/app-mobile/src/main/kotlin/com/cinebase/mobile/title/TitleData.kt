package com.cinebase.mobile.title

import com.cinebase.core.model.CastMember
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Episode
import com.cinebase.core.model.LenientBoolean
import com.cinebase.core.model.LenientDouble
import com.cinebase.core.model.LenientInt
import com.cinebase.core.model.LenientString
import com.cinebase.core.model.SeasonInfo
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.ui.minutes
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** GET /title/{source}/{id}: everything on the website's title page. */
@Serializable
data class TitlePage(
    val item: TitleItem = TitleItem(),
    val facts: TitleFacts = TitleFacts(),
    @Serializable(LenientInt::class) val rank: Int? = null,
    val cast: List<CastMember> = emptyList(),
    @Serializable(LenientString::class) val castTitle: String? = null,
    val related: List<CatalogItem> = emptyList(),
    val similar: List<CatalogItem> = emptyList(),
    @Serializable(LenientString::class) val animeHref: String? = null,
    val seasons: List<SeasonInfo>? = null,
    val initialEpisodes: List<Episode>? = null,
    /** "anime/21" or "1399"; the episodes are at /episodes/{this}/{season}. */
    @Serializable(LenientString::class) val episodesFrom: String? = null,
) {
    val isAnime get() = item.anilistId != null
    val isSeries get() = item.type == "Series" || !seasons.isNullOrEmpty()
    val seasonList get() = seasons.orEmpty()
    val trailer: String? get() = facts.videos.firstOrNull { it.key.isNotBlank() }?.key ?: item.trailerKey?.ifBlank { null }
}

@Serializable
data class TitleItem(
    @Serializable(LenientString::class) val id: String? = null,
    val title: String = "",
    @Serializable(LenientString::class) val type: String? = null,
    @SerialName("anilist_id") @Serializable(LenientString::class) val anilistId: String? = null,
    @SerialName("tmdb_id") @Serializable(LenientString::class) val tmdbId: String? = null,
    @Serializable(LenientString::class) val synopsis: String? = null,
    @SerialName("poster_url") @Serializable(LenientString::class) val posterUrl: String? = null,
    @SerialName("poster_large") @Serializable(LenientString::class) val posterLarge: String? = null,
    @SerialName("clean_poster_url") @Serializable(LenientString::class) val cleanPosterUrl: String? = null,
    @SerialName("backdrop_url") @Serializable(LenientString::class) val backdropUrl: String? = null,
    @SerialName("logo_url") @Serializable(LenientString::class) val logoUrl: String? = null,
    @SerialName("art_color") @Serializable(LenientString::class) val artColor: String? = null,
    @SerialName("trailer_key") @Serializable(LenientString::class) val trailerKey: String? = null,
    @SerialName("release_year") @Serializable(LenientString::class) val releaseYear: String? = null,
    @Serializable(LenientDouble::class) val rating: Double? = null,
    @Serializable(LenientString::class) val genre: String? = null,
    @Serializable(LenientString::class) val language: String? = null,
    @SerialName("duration_min") @Serializable(LenientInt::class) val durationMin: Int? = null,
    @Serializable(LenientString::class) val director: String? = null,
    @Serializable(LenientString::class) val platform: String? = null,
)

@Serializable
data class TitleFacts(
    val genres: List<GenreLink> = emptyList(),
    @Serializable(LenientString::class) val certificate: String? = null,
    @Serializable(LenientString::class) val status: String? = null,
    @Serializable(LenientString::class) val from: String? = null,
    @Serializable(LenientString::class) val to: String? = null,
    @Serializable(LenientBoolean::class) val running: Boolean = false,
    @Serializable(LenientInt::class) val episodes: Int? = null,
    val networks: List<NetworkName> = emptyList(),
    val videos: List<Video> = emptyList(),
)

@Serializable
data class GenreLink(@Serializable(LenientString::class) val name: String? = null, @Serializable(LenientString::class) val href: String? = null)

@Serializable
data class NetworkName(@Serializable(LenientString::class) val name: String? = null)

@Serializable
data class Video(val key: String = "", @Serializable(LenientString::class) val name: String? = null, @Serializable(LenientString::class) val type: String? = null)

/** Where this profile is in the title, and whether it is on My List. */
@Serializable
data class TitleState(val progress: Place? = null, val saved: Boolean = false) {
    @Serializable
    data class Place(
        @Serializable(LenientInt::class) val s: Int? = null,
        @Serializable(LenientInt::class) val e: Int? = null,
        @Serializable(LenientDouble::class) val t: Double? = null,
        @Serializable(LenientDouble::class) val d: Double? = null,
        @Serializable(LenientString::class) val label: String? = null,
    ) {
        /** How far, or null when there is nothing worth showing. */
        val fraction: Float? get() { val at = t ?: 0.0; val all = d ?: 0.0; return if (all > 0 && at > 30) (at / all).toFloat().coerceIn(0f, 1f) else null }
        val minutesLeft: Int? get() = if (fraction == null) null else (((d ?: 0.0) - (t ?: 0.0)) / 60).toInt().takeIf { it > 0 }
    }
}

suspend fun CineApi.titlePage(ref: TitleRef): TitlePage = client.get("title/${ref.source.path}/${ref.id}")
suspend fun CineApi.titleState(ref: TitleRef): TitleState = client.get("title/${ref.source.path}/${ref.id}/state")
suspend fun CineApi.episodesOf(from: String, season: Int): List<Episode> = client.get("episodes/$from/$season")

// ---------------------------------------------------------------- WORDS

private val DAY = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)
/** "2025-01-06" -> "6 Jan 2025"; anything else stays as it is. */
fun day(iso: String?): String? = iso?.ifBlank { null }?.let { d -> runCatching { LocalDate.parse(d.take(10)).format(DAY) }.getOrDefault(d) }

/** "2008–2013" for a show that has ended, else the year it began. */
fun years(p: TitlePage): String? {
    val from = p.facts.from?.take(4)?.ifBlank { null } ?: p.item.releaseYear?.ifBlank { null } ?: return null
    val to = p.facts.to?.take(4)?.ifBlank { null }
    return if (p.isSeries && !p.facts.running && to != null && to != from) "$from–$to" else from
}

fun count(n: Int, one: String) = if (n == 1) "1 $one" else "$n ${one}s"

/** What stands under the name, after the rating. */
fun headFacts(p: TitlePage): List<String> = listOfNotNull(
    years(p),
    p.facts.certificate,
    when {
        p.isAnime && (p.facts.episodes ?: 0) > 1 -> count(p.facts.episodes!!, "episode")
        p.isSeries && !p.isAnime && p.seasonList.isNotEmpty() -> count(p.seasonList.count { it.n > 0 }.coerceAtLeast(1), "season")
        else -> p.item.durationMin?.takeIf { it > 0 }?.let(::minutes)
    },
).filter { it.isNotBlank() }

/** The small print at the end of the page: name and value. */
fun details(p: TitlePage, endsAt: (Int) -> String?): List<Pair<String, String>> {
    val out = mutableListOf<Pair<String, String>>()
    fun add(k: String, v: String?) { if (!v.isNullOrBlank()) out += k to v }
    val f = p.facts
    val min = p.item.durationMin?.takeIf { it > 0 }
    val networks = f.networks.mapNotNull { it.name?.ifBlank { null } }
    add(if (p.isSeries) "Created by" else "Directed by", p.item.director)
    add("Status", f.status)
    add("Language", p.item.language)
    add(if (p.isSeries) "First aired" else "Released", day(f.from))
    if (f.to != f.from) add(if (f.running) "Latest episode" else "Last aired", day(f.to))
    if (p.isSeries) add("Episodes", f.episodes?.toString())
    add(if (p.isSeries) "Episode length" else "Runtime", min?.let(::minutes))
    if (!p.isSeries && min != null) add("Finishes at", endsAt(min))
    if (p.isAnime) add("Studio", p.item.platform) else if (p.item.platform !in networks) add("Streaming on", p.item.platform)
    add(if (networks.size > 1) "Networks" else "Network", networks.joinToString(", "))
    return out
}

// ---------------------------------------------------------------- EPISODES

/** Anime seasons are ranges of 100 episodes, called "Episodes 101–200" like on the website. */
fun seasonName(p: TitlePage, s: SeasonInfo): String = when {
    !p.isAnime -> s.name.ifBlank { "Season ${s.n}" }
    p.seasonList.size == 1 -> "Episodes"
    else -> "Episodes " + s.name.ifBlank { val a = s.start ?: 1; "$a–${a + (s.episodes ?: 1) - 1}" }
}

/** The season (or range) somebody is in, else the first real one. */
fun seasonFor(p: TitlePage, at: TitleState.Place?): Int? {
    val all = p.seasonList
    val now = if (p.isAnime) at?.e?.let { e -> all.firstOrNull { e >= (it.start ?: 1) && e < (it.start ?: 1) + (it.episodes ?: 0) } }
    else at?.s?.let { s -> all.firstOrNull { it.n == s } }
    return (now ?: all.firstOrNull { it.n > 0 } ?: all.firstOrNull())?.n
}

/** Is [e] of season [season] the one being watched? Anime episodes are numbered straight through. */
fun isCurrent(p: TitlePage, at: TitleState.Place?, season: Int?, e: Int) = at?.e == e && (p.isAnime || at.s == season)

/** Titles that only say how many episodes there are still get a list to pick from. */
fun numbered(s: SeasonInfo?): List<Episode> {
    val from = s?.start ?: 1
    return List(s?.episodes ?: 0) { Episode(n = from + it, name = "Episode ${from + it}") }
}

fun episodeTitle(e: Episode) = if (e.name.isBlank() || e.name == "Episode ${e.n}") "Episode ${e.n}" else "${e.n}. ${e.name}"
fun episodeFacts(e: Episode) = listOfNotNull(
    e.runtime?.takeIf { it > 0 }?.let(::minutes),
    day(e.airDate)?.let { if (e.aired) it else "Airs $it" } ?: if (e.aired) null else "Not out yet",
).joinToString(" • ")

fun initials(name: String) = name.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }
