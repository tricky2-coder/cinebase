package com.cinebase.mobile

import android.content.Context
import android.content.Intent
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.MediaKey
import com.cinebase.core.model.TitleSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** How My List and people's own lists store a card. */
val CatalogItem.mediaKey: MediaKey?
    get() = ref?.let { r ->
        val type = when (r.source) {
            TitleSource.ANIME -> "anime"
            TitleSource.TV -> "series"
            TitleSource.MOVIE -> "movie"
            // The website saves a library title that is linked to AniList as that anime
            TitleSource.LOCAL -> if (anilistId != null) return@let MediaKey("anime", anilistId!!) else if (type?.contains("series", ignoreCase = true) == true) "series" else "movie"
        }
        MediaKey(type, r.id)
    }

/** What every signed-in page can use: `val app = LocalApp.current`. */
class AppEnv(
    val container: MobileContainer,
    val session: SessionState.Ready,
    val nav: Navigator,
    val snackbar: SnackbarHostState,
    private val scope: CoroutineScope,
) {
    /** The card whose long-press menu is open. */
    var menuFor by mutableStateOf<CatalogItem?>(null)
    /** The title being added to one of the profile's own lists. */
    var addToListFor by mutableStateOf<CatalogItem?>(null)
    /** The sheet behind the profile picture. */
    var profileSheet by mutableStateOf(false)

    private var said: Job? = null
    /** A short message at the bottom. A newer one replaces the older. */
    fun say(text: String) {
        said?.cancel()
        said = scope.launch { snackbar.showSnackbar(text, withDismissAction = false) }
    }

    fun toggleSaved(item: CatalogItem) {
        val key = item.mediaKey ?: return
        val href = item.ref?.href ?: return
        scope.launch {
            try {
                val saved = container.library.toggle(key, href, item.name, item.posterUrl, item.releaseYear, item.rating)
                say(if (saved) "Added to My List" else "Removed from My List")
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                say("Couldn’t update My List. Try again.")
            }
        }
    }

    fun share(context: Context, title: String, href: String) {
        val link = container.resolve(href) ?: return
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, "$title\n$link")
        context.startActivity(Intent.createChooser(send, null))
    }
}

val LocalApp = staticCompositionLocalOf<AppEnv> { error("Only inside MainScreen") }
