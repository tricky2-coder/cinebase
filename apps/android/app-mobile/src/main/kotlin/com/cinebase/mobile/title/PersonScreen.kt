package com.cinebase.mobile.title

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.NotificationsOff
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.FollowState
import com.cinebase.core.model.PersonRef
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.MobileContainer
import com.cinebase.mobile.ui.Loading
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.PageBar
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterCard
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

class PersonModel(private val container: MobileContainer, private val ref: PersonRef) : ViewModel() {
    var page by mutableStateOf(Loadable<PersonPage>(loading = true)); private set
    var follow by mutableStateOf<FollowState?>(null); private set
    var busy by mutableStateOf(false); private set

    init { load() }

    fun load() {
        page = page.copy(loading = true, error = null)
        viewModelScope.launch {
            page = try {
                Loadable(data = container.api.personPage(ref))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                page.copy(loading = false, error = e)
            }
        }
    }

    /** Asked every time the page appears: it may have been changed on the page of people one follows. */
    fun shown() {
        if (busy) return
        viewModelScope.launch {
            val f = try { container.people.followState(ref) } catch (e: CancellationException) { throw e } catch (_: Exception) { return@launch }
            if (!busy) follow = f
        }
    }

    fun setFollowing(on: Boolean, say: (String) -> Unit) = change(say, if (on) "You’ll hear about new work" else "You no longer follow them") { container.people.setFollowing(ref, on) }
    fun setAlerts(on: Boolean, say: (String) -> Unit) = change(say, if (on) "Alerts are on" else "Alerts are off") { container.people.setNotify(ref, on) }

    private fun change(say: (String) -> Unit, done: String, ask: suspend () -> FollowState) {
        if (busy) return
        busy = true
        viewModelScope.launch {
            try {
                follow = ask()
                say(done)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                say(e.friendly())
            } finally {
                busy = false
            }
        }
    }
}

@Composable
fun PersonScreen(ref: PersonRef) {
    val app = LocalApp.current
    val model = viewModel { PersonModel(app.container, ref) }
    LifecycleResumeEffect(model) { model.shown(); onPauseOrDispose { } }
    val page = model.page.data
    val error = model.page.error
    Box(Modifier.fillMaxSize()) {
        when {
            page != null -> PersonContent(model, page)
            error is ApiException && error.status == 404 -> Message("This person isn’t here", "There is no page for them.", icon = Icons.Rounded.PersonOff, button = "Go back", onClick = app.nav::back)
            error != null -> Message("This page didn’t load", error.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again", onClick = model::load)
            else -> Loading()
        }
        PageBar("")
    }
}

@Composable
private fun PersonContent(model: PersonModel, page: PersonPage) {
    val sizes = LocalSizes.current
    val app = LocalApp.current
    val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 64.dp
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = top, bottom = LocalBottomBar.current + 28.dp)) {
        item("head", "head") { Head(model, page.person) }
        item("known", "row") { PosterRow("Known for", page.knownFor, Modifier.padding(top = 14.dp), caption = ::credit) }
        if (page.collaborators.isNotEmpty()) item("with", "faces") {
            Column(Modifier.padding(top = 10.dp)) {
                RowHeader("Often works with")
                LazyRow(contentPadding = PaddingValues(horizontal = sizes.margin - 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    itemsIndexed(page.collaborators, key = { i, _ -> i }) { _, c -> Face(c.name, c.role, c.photo) { app.nav.href(c.href ?: "/person/${c.id}") } }
                }
            }
        }
        credits("Movies", page.films, sizes.columns)
        credits("Shows", page.tvShows, sizes.columns)
    }
}

private fun LazyListScope.credits(title: String, items: List<CatalogItem>, columns: Int) {
    if (items.isEmpty()) return
    item(title, "header") { RowHeader("$title (${items.size})", Modifier.padding(top = 10.dp)) }
    itemsIndexed(items.chunked(columns), key = { i, _ -> "$title$i" }, contentType = { _, _ -> "grid" }) { _, row ->
        val sizes = LocalSizes.current
        val w = (sizes.width - sizes.margin * 2 - sizes.gap * (columns - 1)) / columns
        Row(Modifier.padding(start = sizes.margin, end = sizes.margin, bottom = 12.dp), Arrangement.spacedBy(sizes.gap)) { row.forEach { PosterCard(it, width = w, caption = credit(it)) } }
    }
}

@Composable
private fun Head(model: PersonModel, p: PersonPage.Info) {
    val sizes = LocalSizes.current
    val story = remember(p) { p.story }
    Column(Modifier.padding(horizontal = sizes.margin).widthIn(max = 760.dp), Arrangement.spacedBy(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(if (sizes.isWide) 160.dp else 112.dp).aspectRatio(.75f).clip(RoundedCornerShape(12.dp)).background(LocalCineTheme.current.surface), Alignment.Center) {
                if (p.photo.isNullOrBlank()) Text(initials(p.name), style = MaterialTheme.typography.headlineLarge, color = Tones.Muted)
                else Picture(Pictures.poster(p.photo), p.name, Modifier.fillMaxSize(), align = Alignment.TopCenter, ghost = false)
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(5.dp)) {
                Text(p.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall, color = Color.White)
                if (!p.department.isNullOrBlank()) Text(p.department, style = MaterialTheme.typography.titleSmall, color = Tones.Muted)
                p.lines.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = Tones.Muted) }
            }
        }
        Follow(model)
        if (story.isNotBlank()) Expandable(story, 5)
    }
}

@Composable
private fun Follow(model: PersonModel) {
    val app = LocalApp.current
    val f = model.follow
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        if (f?.following == true) {
            SideButton("Following", { model.setFollowing(false, app::say) }, icon = Icons.Rounded.Check)
            RoundButton(
                if (f.notifyEnabled) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsOff, if (f.notifyEnabled) "Turn alerts off" else "Turn alerts on",
                { model.setAlerts(!f.notifyEnabled, app::say) },
            )
        } else MainButton("Follow", { model.setFollowing(true, app::say) }, icon = Icons.Rounded.Add, enabled = f != null)
    }
}
