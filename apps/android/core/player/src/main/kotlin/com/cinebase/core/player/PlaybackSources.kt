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
    data class Embed(val option: PlayerOption) : PlaybackSource {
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

    fun isVidyHost(host: String?): Boolean {
        val h = host?.lowercase()?.trimEnd('.') ?: return false
        return h == "vidy.st" || h.endsWith(".vidy.st")
    }

    /**
     * Servers for a title, in the website's order (Vidy -> Server 1 -> Direct -> other mirrors),
     * with the user's preferred server (Settings) moved to the front.
     * Direct needs a TMDB or IMDb id (movies/series) or an AniList id (anime); without one it is left out.
     */
    fun forTitle(detail: TitleDetail, preferred: PreferredServer): List<PlaybackSource> =
        forTitle(detail, preferred.key)

    fun forTitle(detail: TitleDetail, preferredKey: String): List<PlaybackSource> {
        val canDirect = if (detail.isAnime) !detail.item.anilistId.isNullOrBlank()
        else !detail.item.tmdbId.isNullOrBlank() || !detail.item.imdbId.isNullOrBlank()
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

    private fun findPreferred(ordered: List<PlaybackSource>, rawKey: String): PlaybackSource? {
        val key = (PreferredServer.fromStored(rawKey)?.key ?: rawKey).trim().lowercase()
        if (key.isEmpty()) return null
        return when {
            key == "direct" || key == "direct:sub" ->
                ordered.firstOrNull { it is PlaybackSource.Direct && it.audio == PlaybackSource.AUDIO_SUB }
                    ?: ordered.firstOrNull { it is PlaybackSource.Direct }
            key == "direct:dub" ->
                ordered.firstOrNull { it is PlaybackSource.Direct && it.audio == PlaybackSource.AUDIO_DUB }
                    ?: ordered.firstOrNull { it is PlaybackSource.Direct }
            isVidyHost(key) || key == "embed:$VIDY" || key == "embed:vidy.st" ->
                ordered.firstOrNull { it is PlaybackSource.Embed && isVidyHost(it.option.key) }
            else -> {
                val bare = key.removePrefix("embed:")
                val bareApex = bare.removePrefix("www.")
                ordered.firstOrNull {
                    it is PlaybackSource.Embed && (
                        it.option.key.equals(bare, ignoreCase = true) ||
                            it.option.key.lowercase().removePrefix("www.") == bareApex
                        )
                }
            }
        }
    }
}
