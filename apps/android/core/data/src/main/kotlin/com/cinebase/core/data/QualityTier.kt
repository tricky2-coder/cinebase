package com.cinebase.core.data

/**
 * The three resolutions the player offers. Each one is a ceiling: the player plays the best video
 * at or below it, adapting downwards when the connection can't keep up.
 *
 * Videos are sorted by their frame, not their height alone: a 1920×800 scope film is 1080p and a
 * 3840×1600 one is 4K. [maxWidth]/[maxHeight] leave room for DCI and odd encodes (1998×1080,
 * 2048×858, 1366×768) without letting the next tier in.
 */
enum class QualityTier(val label: String, val lines: Int, val maxWidth: Int, val maxHeight: Int) {
    UHD("4K", 2160, Int.MAX_VALUE, Int.MAX_VALUE),
    FHD("1080p", 1080, 2048, 1200),
    HD("720p", 720, 1366, 800);

    /** True when a video of [width]×[height] fits under this ceiling (unknown sizes are ≤ 0). */
    fun fits(width: Int, height: Int): Boolean =
        (width <= 0 || width <= maxWidth) && (height <= 0 || height <= maxHeight)

    companion object {
        val DEFAULT = FHD

        /** Stored value back to a tier; anything unknown is the default (1080p). */
        fun fromStored(value: String?): QualityTier =
            entries.firstOrNull { it.name.equals(value?.trim(), ignoreCase = true) || it.label.equals(value?.trim(), ignoreCase = true) }
                ?: DEFAULT

        /** The tier a video of [width]×[height] belongs to; null when both are unknown. */
        fun of(width: Int, height: Int): QualityTier? = when {
            width <= 0 && height <= 0 -> null
            HD.fits(width, height) -> HD
            FHD.fits(width, height) -> FHD
            else -> UHD
        }

        /**
         * The tier of a server's quality label: "1080p", "4K", "UHD", "HD", "720"; null when the
         * label says nothing about size ("Auto", "Original"). [rank] is the label's line count.
         */
        fun ofLines(rank: Int): QualityTier? = when {
            rank <= 0 -> null
            rank <= HD.lines + 80 -> HD
            rank <= FHD.lines + 120 -> FHD
            else -> UHD
        }
    }
}
