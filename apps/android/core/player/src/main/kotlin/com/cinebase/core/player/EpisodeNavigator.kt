package com.cinebase.core.player

import com.cinebase.core.model.TitleDetail

/** A season/episode pair. For anime, [season] is the 100-episode tab index and [episode] is absolute. */
data class EpisodeRef(val season: Int?, val episode: Int)

object EpisodeNavigator {

    /** Wall-clock seconds for the final ten seconds of playback, including after a seek. */
    fun countdownSeconds(remainingMs: Long, speed: Float): Int? {
        if (remainingMs <= 0 || speed <= 0f) return null
        val seconds = kotlin.math.ceil(remainingMs / (1000.0 * speed)).toInt()
        return seconds.takeIf { it in 1..10 }
    }

    /** The episode after ([season], [episode]), or null for movies, the last episode, or unknown counts. */
    fun next(detail: TitleDetail, season: Int?, episode: Int?): EpisodeRef? {
        if (!detail.isSeries || episode == null) return null
        val seasons = detail.seasons ?: return null
        if (detail.isAnime) {
            val total = detail.item.episodeCount
                ?: seasons.sumOf { it.episodes ?: 0 }.takeIf { it > 0 }
                ?: return null
            val nextEpisode = episode + 1
            if (nextEpisode > total) return null
            return EpisodeRef(animeTab(detail, nextEpisode) ?: season, nextEpisode)
        }
        val index = seasons.indexOfFirst { it.n == (season ?: seasons.firstOrNull()?.n ?: return null) }
        if (index < 0) return null
        val count = seasons[index].episodes ?: return null
        if (episode < count) return EpisodeRef(seasons[index].n, episode + 1)
        val following = seasons.getOrNull(index + 1) ?: return null
        return EpisodeRef(following.n, 1)
    }

    /** Which anime episode tab (100-episode chunk) contains [episode]. */
    fun animeTab(detail: TitleDetail, episode: Int): Int? =
        detail.seasons?.firstOrNull { s ->
            val start = s.start ?: 1
            episode >= start && episode < start + (s.episodes ?: 0)
        }?.n

    /** "S2 E5", "Episode 37", or null for movies. */
    fun label(detail: TitleDetail, season: Int?, episode: Int?): String? = when {
        !detail.isSeries || episode == null -> null
        detail.isAnime -> "Episode $episode"
        else -> "S${season ?: 1} E$episode"
    }
}
