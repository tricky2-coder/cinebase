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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.ListItem
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.Loadable
import com.cinebase.core.data.PeopleRepository
import com.cinebase.core.model.PersonNotification
import com.cinebase.core.model.TitleRef
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.RemoteImage
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The list lives here, not in the screen, so it survives opening a title and coming back, and a
 * mark-read call is not cancelled when the screen leaves composition.
 */
class NotificationsViewModel(private val people: PeopleRepository) : ViewModel() {
    private val _state = MutableStateFlow<Loadable<List<PersonNotification>>>(Loadable.loading())
    val state: StateFlow<Loadable<List<PersonNotification>>> = _state.asStateFlow()
    private var job: Job? = null

    /** Each visit also asks the server to look for new releases (the old list stays on screen meanwhile). */
    fun load() {
        job?.cancel()
        job = viewModelScope.launch {
            _state.value = Loadable.loading(_state.value.data)
            _state.value = try {
                Loadable(data = people.notifications(sync = true).notifications)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Loadable(data = _state.value.data, error = e)
            }
        }
    }

    /** Shown as read at once; the server call runs in the background. */
    fun markRead(id: Int) {
        update { if (it.id == id) it.copy(isRead = true) else it }
        viewModelScope.launch { runCatching { people.markRead(id) } }
    }

    fun markAllRead() {
        viewModelScope.launch {
            runCatching { people.markAllRead() }
            update { it.copy(isRead = true) }
        }
    }

    private fun update(change: (PersonNotification) -> PersonNotification) {
        _state.value = _state.value.copy(data = _state.value.data?.map(change))
    }
}

/** New releases from followed people. Opening one opens the title and marks it read. */
@Composable
fun NotificationsScreen(people: PeopleRepository, onOpenTitle: (TitleRef) -> Unit) {
    val vm = viewModel { NotificationsViewModel(people) }
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.load() }

    Column(Modifier.fillMaxSize().background(CineColors.Background).padding(top = 32.dp)) {
        Row(
            Modifier.padding(horizontal = 48.dp).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Notifications", style = MaterialTheme.typography.headlineMedium)
            if (state.data?.any { !it.isRead } == true) {
                OutlinedButton(onClick = vm::markAllRead) { Text("Mark all read") }
            }
        }
        val items = state.data
        when {
            items == null && state.loading -> LoadingView(message = "Checking for new releases…")
            items == null -> ErrorView(state.error?.userMessage() ?: "Couldn't load notifications.", onRetry = vm::load)
            items.isEmpty() -> Text(
                "No new releases yet. Follow actors and voice actors from their pages (open someone in a title's cast) to be told when they have something new.",
                color = CineColors.Muted,
                modifier = Modifier.padding(48.dp).width(720.dp),
            )
            else -> LazyColumn(
                contentPadding = PaddingValues(horizontal = 48.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(items, key = { it.id }) { n ->
                    ListItem(
                        selected = false,
                        onClick = {
                            // Open straight away; don't wait for the mark-read round trip. A second
                            // OK while the page opens is dropped by the app's navigation guard.
                            n.titleRef?.let(onOpenTitle)
                            if (!n.isRead) vm.markRead(n.id)
                        },
                        headlineContent = {
                            Text(n.workTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        },
                        supportingContent = {
                            Text(
                                listOfNotNull("New from ${n.personName}", n.releaseDate).joinToString(" · "),
                                color = CineColors.Muted,
                                maxLines = 1,
                            )
                        },
                        leadingContent = {
                            Box(Modifier.size(width = 48.dp, height = 72.dp).clip(RoundedCornerShape(6.dp)).background(CineColors.SurfaceRaised)) {
                                Images.poster(n.posterUrl)?.let { RemoteImage(it, null, Modifier.fillMaxSize()) }
                            }
                        },
                        trailingContent = {
                            if (!n.isRead) Box(Modifier.size(10.dp).clip(RoundedCornerShape(5.dp)).background(CineColors.Accent))
                        },
                    )
                }
            }
        }
    }
}
