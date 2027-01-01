package com.cinebase.core.player

import com.cinebase.core.data.PreferredServer
import com.cinebase.core.model.PlayerOption
import com.cinebase.core.model.TitleDetail

/** One server the user can pick in the player. */
sealed interface PlaybackSource {
    val label: String
    val id: String

    /**
     * An embed player page (Vidy, Server 1, other mirrors). Stage A sniffs its stream into
     * ExoPlayer; if that fails, Stage B shows the page itself in the ad-shielded WebView.
     */
    data class Embed(val option: PlayerOption, val audio: String = AUDIO_SUB) : PlaybackSource {
        override val label: String get() = option.label.ifBlank { option.key }
        override val id: String get() = "embed:${option.key}"
    }

    /** the /api/v1/streams endpoints HLS/MP4 sources, played natively. [audio] matters for anime only. */
    data class Direct(val audio: String = AUDIO_SUB, val anime: Boolean = false) : PlaybackSource {
        override val label: String get() = if (!anime) "Direct (Auto)" else if (audio == AUDIO_DUB) "Direct · Dub" else "Direct · Sub"
        override val id: String get() = "direct:$audio"
    }

    companion object {
        const val AUDIO_SUB = "sub"
        const val AUDIO_DUB = "dub"
    }
}

object PlaybackSources {
    const val VIDY = "www.vidy.st"
    const val SERVER_1 = "embed.pstream.cfd"
    const val DIRECT = "direct"

    /** Matches `vidy.st` and any subdomain such as `www.vidy.st`. */
    fun isVidyHost(host: String?): Boolean {
        val h = host?.trim()?.trimEnd('.')?.lowercase() ?: return false
        return h == "vidy.st" || h.endsWith(".vidy.st")
    }

    /**
     * Servers for a title, in the website's order (Vidy -> Server 1 -> Direct -> other mirrors),
     * with the user's preferred server key (Settings) moved to the front.
     * Direct needs a TMDB or IMDb id (movies/series) or an AniList id (anime); without one it is left out.
     */
    fun forTitle(detail: TitleDetail, preferredKey: String): List<PlaybackSource> {
        val canDirect = if (detail.isAnime) {
            detail.item.anilistId != null
        } else {
            detail.item.tmdbId != null || detail.item.imdbId != null
        }
        val ordered = buildList {
            for (option in detail.playerOptions) {
                when {
                    option.kind == "embed" && !option.urlTemplate.isNullOrBlank() -> add(PlaybackSource.Embed(option))
                    option.kind == "direct" && canDirect && none { it is PlaybackSource.Direct } -> {
                        if (detail.isAnime) {
                            add(PlaybackSource.Direct(PlaybackSource.AUDIO_SUB, anime = true))
                            add(PlaybackSource.Direct(PlaybackSource.AUDIO_DUB, anime = true))
                        } else {
                            add(PlaybackSource.Direct())
                        }
                    }
                }
            }
        }
        val first = findPreferred(ordered, preferredKey) ?: return ordered
        return listOf(first) + ordered.filter { it != first }
    }

    fun forTitle(detail: TitleDetail, preferred: PreferredServer): List<PlaybackSource> =
        forTitle(detail, preferred.key)

    private fun findPreferred(ordered: List<PlaybackSource>, rawKey: String): PlaybackSource? {
        val key = PreferredServer.normalizeKey(rawKey).lowercase()
        return when {
            key.equals(DIRECT, ignoreCase = true) -> ordered.firstOrNull { it is PlaybackSource.Direct }
            isVidyHost(key) -> ordered.firstOrNull { it is PlaybackSource.Embed && isVidyHost(it.option.key) }
            else -> ordered.firstOrNull {
                it is PlaybackSource.Embed && it.option.key.lowercase().removePrefix("www.") == key.removePrefix("www.")
            }
        }
    }
}
