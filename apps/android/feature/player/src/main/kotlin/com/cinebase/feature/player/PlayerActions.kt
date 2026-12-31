package com.cinebase.feature.player

import com.cinebase.core.player.EpisodeRef
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.presentation.PlayerViewModel

/**
 * What the TV player controls can ask of playback. [PlayerViewModel] does it for real; the debug
 * player playground drives the same controls against a sample video.
 */
interface PlayerActions {
    fun togglePlay()
    fun play()
    fun pause()
    fun seekBy(deltaMs: Long)
    fun seekTo(positionMs: Long)
    fun playNext()
    fun playEpisode(episode: EpisodeRef)
    fun dismissNext()
    fun selectTrack(type: Int, id: String?)
    fun selectServerAudio(code: String)
    fun selectAnimeAudio(audio: String)
    fun selectQuality(id: String)
    fun findOnlineSubtitles()
    fun switchSource(source: PlaybackSource)
    fun setSpeed(speed: Float)

    /** Direct (Auto) asks every source it knows (Kari's full search), from where playback is. */
    fun searchAllSources() {}
}

internal class ViewModelActions(private val vm: PlayerViewModel) : PlayerActions {
    override fun togglePlay() = vm.togglePlay()
    override fun play() = vm.play()
    override fun pause() = vm.pause()
    override fun seekBy(deltaMs: Long) = vm.seekBy(deltaMs)
    override fun seekTo(positionMs: Long) = vm.seekTo(positionMs)
    override fun playNext() = vm.playNext()
    override fun playEpisode(episode: EpisodeRef) = vm.playEpisode(episode)
    override fun dismissNext() = vm.dismissNext()
    override fun selectTrack(type: Int, id: String?) = vm.selectTrack(type, id)
    override fun selectServerAudio(code: String) = vm.selectServerAudio(code)
    override fun selectAnimeAudio(audio: String) = vm.selectAnimeAudio(audio)
    override fun selectQuality(id: String) = vm.selectQuality(id)
    override fun findOnlineSubtitles() = vm.findOnlineSubtitles()
    override fun switchSource(source: PlaybackSource) = vm.switchSource(source)
    override fun setSpeed(speed: Float) = vm.setSpeed(speed)
    override fun searchAllSources() = vm.retryAllSources()
}
