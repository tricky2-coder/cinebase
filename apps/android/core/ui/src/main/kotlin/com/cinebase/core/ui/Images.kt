package com.cinebase.core.ui

/**
 * TMDB lets us pick the image width in the URL. Ask for what a TV card actually draws instead
 * of the larger sizes the website uses, so low-RAM sticks decode less.
 *   posters  -> w342   backdrops -> w780 (hero uses w1280)   stills -> w300
 */
object Images {
    private val TMDB_SIZE = Regex("(image\\.tmdb\\.org/t/p/)(w\\d+|original)/")

    fun poster(url: String?): String? = resize(url, "w342")
    fun backdrop(url: String?): String? = resize(url, "w780")
    fun hero(url: String?): String? = resize(url, "w1280")
    fun still(url: String?): String? = resize(url, "w300")
    fun profile(url: String?): String? = resize(url, "w185")

    private fun resize(url: String?, size: String): String? {
        if (url.isNullOrBlank()) return null
        return url.replace(TMDB_SIZE) { m -> "${m.groupValues[1]}$size/" }
    }
}
