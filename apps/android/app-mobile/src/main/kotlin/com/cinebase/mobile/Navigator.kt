package com.cinebase.mobile

import android.net.Uri
import android.os.SystemClock
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef

/** The three catalogues with filters. [path] is the API's, [web] the website's. */
enum class Catalogue(val id: String, val noun: String, val path: String, val web: String) {
    MOVIE("movie", "Movies", "browse/movie", "/movies"),
    TV("tv", "Shows", "browse/tv", "/series"),
    ANIME("anime", "Anime", "anime/browse", "/anime/browse");

    val filters: String get() = if (this == ANIME) "anime/filters" else "$path/filters"
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: MOVIE }
}

/** Where a website address leads in the app. */
sealed interface Place {
    data class Title(val ref: TitleRef) : Place
    data class Browse(val kind: Catalogue, val query: Map<String, String>) : Place
    data class Person(val source: String, val id: String) : Place
    data class UserList(val id: String) : Place
    /** A page without arguments; [route] is one of [Routes]. */
    data class Page(val route: String) : Place

    companion object {
        fun of(href: String?): Place? {
            if (href.isNullOrBlank()) return null
            val path = href.substringBefore('?').substringBefore('#')
            val p = path.split('/').filter { it.isNotEmpty() }
            return when (p.firstOrNull()) {
                "movies" -> Browse(Catalogue.MOVIE, query(href))
                "series" -> Browse(Catalogue.TV, query(href))
                "anime" -> when (p.getOrNull(1)) {
                    "browse" -> Browse(Catalogue.ANIME, query(href))
                    "schedule" -> Page(Routes.SCHEDULE)
                    else -> Page(Routes.ANIME)
                }
                "person" -> when (p.size) {
                    2 -> Person("tmdb", p[1])
                    3 -> Person(if (p[1] == "anime") "anime" else "tmdb", p[2])
                    else -> null
                }
                "lists" -> if (p.size == 2) UserList(p[1]) else Page(Routes.LISTS)
                "calendar" -> Page(Routes.CALENDAR)
                "watchlist" -> Page(Routes.MY_LIST)
                "history" -> Page(Routes.HISTORY)
                else -> TitleRef.fromHref(path)?.let { Title(it) }
            }
        }

        fun query(href: String): Map<String, String> = href.substringAfter('?', "").substringBefore('#').split('&').mapNotNull {
            val (k, v) = it.split('=', limit = 2).takeIf { kv -> kv.size == 2 && kv[1].isNotEmpty() } ?: return@mapNotNull null
            java.net.URLDecoder.decode(k, "UTF-8") to java.net.URLDecoder.decode(v, "UTF-8")
        }.toMap()
    }
}

object Routes {
    const val HOME = "home"
    const val MOVIES = "movies"
    const val SHOWS = "shows"
    const val ANIME = "anime"
    const val SEARCH = "search"
    const val MY_LIST = "mylist"
    const val LISTS = "lists"
    const val HISTORY = "history"
    const val CALENDAR = "calendar"
    const val SCHEDULE = "schedule"
    const val NOTIFICATIONS = "notifications"
    const val FOLLOWING = "following"
    const val SETTINGS = "settings"
    const val TITLE = "title/{source}/{id}"
    const val PLAY = "play/{source}/{id}?s={s}&e={e}"
    const val BROWSE = "browse/{kind}?q={q}&title={title}"
    const val PERSON = "person/{source}/{id}"
    const val LIST = "list/{id}"
}

/** Every way to get from one page to another. */
class Navigator(val controller: NavHostController) {
    private var last = ""
    private var lastAt = 0L

    /**
     * A double tap must not open a page twice. Not launchSingleTop: that only compares the kind of page,
     * so a title opened from another title would not open at all.
     */
    private fun go(route: String) {
        val now = SystemClock.elapsedRealtime()
        if (route == last && now - lastAt < 600) return
        last = route
        lastAt = now
        controller.navigate(route)
    }

    fun back() { if (controller.previousBackStackEntry != null) controller.popBackStack() }
    fun tab(route: String) = controller.navigate(route) {
        popUpTo(controller.graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }

    fun page(route: String) = go(route)
    fun title(ref: TitleRef) = go("title/${ref.source.path}/${ref.id}")
    fun title(item: CatalogItem) { item.ref?.let(::title) }
    /** Starts playing; without an episode it goes on where this profile left off. */
    fun play(ref: TitleRef, season: Int? = null, episode: Int? = null) = go("play/${ref.source.path}/${ref.id}?s=${season ?: -1}&e=${episode ?: -1}")
    fun play(item: CatalogItem) { item.ref?.let { play(it, item.season, item.episode) } }
    fun person(source: String, id: String) = go("person/$source/$id")
    fun list(id: String) = go("list/${Uri.encode(id)}")
    fun browse(kind: Catalogue, query: Map<String, String> = emptyMap(), title: String? = null) {
        val q = query.entries.joinToString("&") { "${Uri.encode(it.key)}=${Uri.encode(it.value)}" }
        go("browse/${kind.id}?q=${Uri.encode(q)}&title=${Uri.encode(title.orEmpty())}")
    }

    /** Opens a website address ("/movies?provider=8", "/tv/1399"). Returns false if the app has no such page. */
    fun href(href: String?, title: String? = null): Boolean {
        when (val p = Place.of(href) ?: return false) {
            is Place.Title -> title(p.ref)
            is Place.Browse -> browse(p.kind, p.query, title)
            is Place.Person -> person(p.source, p.id)
            is Place.UserList -> list(p.id)
            is Place.Page -> if (p.route == Routes.ANIME) tab(p.route) else page(p.route)
        }
        return true
    }
}
