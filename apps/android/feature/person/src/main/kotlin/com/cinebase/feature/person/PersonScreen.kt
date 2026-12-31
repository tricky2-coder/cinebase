package com.cinebase.feature.person

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Button
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.Loadable
import com.cinebase.core.data.PeopleRepository
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.FollowState
import com.cinebase.core.model.PersonDetail
import com.cinebase.core.model.PersonRef
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.PosterRow
import com.cinebase.core.ui.RemoteImage
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class PersonViewModel(private val people: PeopleRepository, val ref: PersonRef) : ViewModel() {
    private val _detail = MutableStateFlow<Loadable<PersonDetail>>(Loadable.loading())
    val detail: StateFlow<Loadable<PersonDetail>> = _detail.asStateFlow()

    private val _follow = MutableStateFlow<FollowState?>(null)
    val follow: StateFlow<FollowState?> = _follow.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch {
            _detail.value = Loadable.loading(_detail.value.data)
            _detail.value = try {
                Loadable(data = people.person(ref))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Loadable(data = _detail.value.data, error = e)
            }
        }
        viewModelScope.launch {
            _follow.value = try { people.followState(ref) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
        }
    }

    fun clearMessage() { _message.value = null }

    fun toggleFollow() = update { current -> people.setFollowing(ref, !(current?.following ?: false)) }

    fun toggleAlerts() = update { current ->
        if (current?.following != true) current else people.setNotify(ref, !current.notifyEnabled)
    }

    private fun update(block: suspend (FollowState?) -> FollowState?) {
        viewModelScope.launch {
            try {
                val next = block(_follow.value)
                _follow.value = next
                _message.value = when {
                    next?.following != true -> "Unfollowed"
                    next.notifyEnabled -> "Following — you'll be alerted about new releases"
                    else -> "Following — alerts off"
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _message.value = "Couldn't update. Try again."
            }
        }
    }
}

/** Actor / voice actor / staff page: bio, follow + release alerts, Known For and filmography rows. */
@Composable
fun PersonScreen(ref: PersonRef, people: PeopleRepository, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel(key = "person-${ref.key}") { PersonViewModel(people, ref) }
    val state by vm.detail.collectAsStateWithLifecycle()
    val follow by vm.follow.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val followFocus = remember { FocusRequester() }
    // Follow gets focus on the first visit only. Back from a title, focus goes to the card that
    // opened it ("rowIndex|itemKey", saved with the page) instead of jumping to Follow or nowhere.
    var visited by rememberSaveable(ref.key) { mutableStateOf(false) }
    var lastCard by rememberSaveable(ref.key) { mutableStateOf<String?>(null) }
    var restoring by remember { mutableStateOf<String?>(if (visited) lastCard else null) }
    // "Following…" / "Unfollowed" fade out like the other pages' notices
    LaunchedEffect(message) {
        if (message != null) {
            delay(2600)
            vm.clearMessage()
        }
    }

    val d = state.data
    when {
        d == null && state.loading -> LoadingView()
        d == null -> ErrorView(state.error?.userMessage() ?: "Person not found.", onRetry = vm::load)
        else -> {
            val rows = buildList {
                if (d.knownFor.isNotEmpty()) add(CatalogRow("Known for", items = d.knownFor))
                if (d.filmography.acting.isNotEmpty()) add(CatalogRow(if (ref.source.path == "anime") "Roles" else "Acting", items = d.filmography.acting))
                if (d.filmography.production.isNotEmpty()) add(CatalogRow("Production", items = d.filmography.production))
                if (d.filmography.crew.isNotEmpty()) add(CatalogRow("Crew", items = d.filmography.crew))
                if (d.filmography.appearances.isNotEmpty()) add(CatalogRow("Appearances", items = d.filmography.appearances))
            }
            LazyColumn(
                Modifier.fillMaxSize().background(CineColors.Background),
                contentPadding = PaddingValues(vertical = 48.dp),
                verticalArrangement = Arrangement.spacedBy(28.dp),
            ) {
                item(key = "header") {
                    Row(Modifier.padding(horizontal = 48.dp), horizontalArrangement = Arrangement.spacedBy(32.dp)) {
                        Box(Modifier.size(width = 180.dp, height = 240.dp).clip(RoundedCornerShape(12.dp)).background(CineColors.SurfaceRaised)) {
                            val photo = Images.poster(d.person.photo)
                            if (photo != null) RemoteImage(photo, d.person.name, Modifier.fillMaxSize())
                            else Text(d.person.name.take(1), modifier = Modifier.align(Alignment.Center), style = MaterialTheme.typography.displaySmall)
                        }
                        Column(Modifier.width(640.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(d.person.name, style = MaterialTheme.typography.displaySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            val facts = listOfNotNull(
                                d.person.department,
                                d.person.birthday?.let { b -> if (d.person.age != null && d.person.deathday == null) "Born $b (age ${d.person.age})" else "Born $b" },
                                d.person.deathday?.let { "Died $it" },
                                d.person.birthplace,
                            )
                            if (facts.isNotEmpty()) Text(facts.joinToString(" · "), color = CineColors.Muted)
                            cleanBio(d.person.biography)?.let {
                                Text(it, maxLines = 6, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                val following = follow?.following == true
                                Button(onClick = vm::toggleFollow, enabled = follow != null, modifier = Modifier.focusRequester(followFocus)) {
                                    Text(if (following) "✓  Following" else "+  Follow")
                                }
                                if (following) {
                                    OutlinedButton(onClick = vm::toggleAlerts) {
                                        Text(if (follow?.notifyEnabled == true) "🔔  Alerts on" else "🔕  Alerts off")
                                    }
                                }
                                message?.let { Text(it, color = CineColors.Muted) }
                            }
                        }
                    }
                }
                rows.forEachIndexed { i, row ->
                    item(key = "row-$i") {
                        PosterRow(
                            row,
                            onItemClick = onOpen,
                            onItemFocused = { lastCard = "$i|${it.key}" },
                            restoreKey = restoring?.takeIf { it.startsWith("$i|") }?.substringAfter('|'),
                            onRestored = { restoring = null },
                        )
                    }
                }
            }
            LaunchedEffect(ref) {
                if (!visited) {
                    visited = true
                    withFrameNanos { } // the header is a lazy item: let it attach first
                    runCatching { followFocus.requestFocus() }
                } else {
                    // The saved card focuses itself (PosterRow restoreKey). If it is not on screen,
                    // fall back to Follow when that is composed rather than leaving nothing focused.
                    repeat(5) { withFrameNanos { } }
                    if (restoring != null || lastCard == null) {
                        restoring = null
                        runCatching { followFocus.requestFocus() }
                    }
                }
            }
        }
    }
}

/**
 * TMDB bios are plain text; AniList bios carry Markdown / HTML bits (links, __bold__, ~!spoilers!~).
 * Show readable text only.
 */
internal fun cleanBio(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    return raw
        .replace(Regex("~!.*?!~", RegexOption.DOT_MATCHES_ALL), "")      // spoilers
        .replace(Regex("<[^>]+>"), "")                                     // html tags
        .replace(Regex("""\[([^\]]+)]\([^)]+\)"""), "$1")                  // [text](link)
        .replace(Regex("__|\\*\\*"), "")
        .replace(Regex("\n{3,}"), "\n\n")
        .trim()
        .ifBlank { null }
}
