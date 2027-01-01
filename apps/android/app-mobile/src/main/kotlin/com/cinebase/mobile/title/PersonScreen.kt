package com.cinebase.mobile.title

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.Crossfade
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.FollowState
import com.cinebase.core.model.PersonRef
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.MobileContainer
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.Loading
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterCard
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Sizes
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.rowRest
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
    val list = rememberLazyListState()
    val state = when { page != null -> Show.PAGE; error is ApiException && error.status == 404 -> Show.GONE; error != null -> Show.FAILED; else -> Show.WAITING }
    Box(Modifier.fillMaxSize()) {
        Crossfade(state, animationSpec = Motion.normal(), label = "page") { show ->
            when (show) {
                Show.PAGE -> if (page != null) PersonContent(model, page, list)
                Show.GONE -> Message("This person isn’t here", "There is no page for them.", icon = Icons.Rounded.PersonOff, button = "Go back", onClick = app.nav::back)
                Show.FAILED -> Message("This page didn’t load", error?.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again", onClick = model::load)
                Show.WAITING -> PersonWaiting()
            }
        }
        FadingBar(page?.person?.name.orEmpty(), MaterialTheme.colorScheme.background, list, 100.dp, disc = false)
    }
}

@Composable
private fun pageTop() = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 64.dp
private val Sizes.photo: Dp get() = if (isWide) 160.dp else 112.dp

@Composable
private fun PersonWaiting() {
    val sizes = LocalSizes.current
    Column(Modifier.fillMaxSize().clipToBounds().padding(top = pageTop()).semantics { contentDescription = "Loading" }, Arrangement.spacedBy(16.dp)) {
        Row(Modifier.padding(horizontal = sizes.margin), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            Ghost(Modifier.width(sizes.photo).aspectRatio(.75f), RoundedCornerShape(Corners.Panel))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Ghost(Modifier.size(170.dp, 24.dp)); Ghost(Modifier.size(90.dp, 14.dp)); Ghost(Modifier.size(140.dp, 12.dp)) }
        }
        Ghost(Modifier.padding(horizontal = sizes.margin).size(118.dp, 48.dp), CircleShape)
        Column(Modifier.padding(horizontal = sizes.margin), Arrangement.spacedBy(8.dp)) { repeat(3) { Ghost(Modifier.fillMaxWidth(if (it == 2) .6f else 1f).height(12.dp), RoundedCornerShape(4.dp)) } }
        GhostRow()
    }
}

@Composable
private fun PersonContent(model: PersonModel, page: PersonPage, list: LazyListState) {
    val sizes = LocalSizes.current
    val app = LocalApp.current
    val faces = rememberLazyListState()
    LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(top = pageTop(), bottom = LocalBottomBar.current + 28.dp)) {
        item("head", "head") { Head(model, page.person) }
        item("known", "row") { PosterRow("Known for", page.knownFor, Modifier.padding(top = ABOVE), caption = ::credit) }
        if (page.collaborators.isNotEmpty()) item("with", "faces") {
            Column(Modifier.padding(top = ABOVE)) {
                RowHeader("Often works with")
                LazyRow(state = faces, flingBehavior = rowRest(faces), contentPadding = PaddingValues(horizontal = sizes.margin - 8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    itemsIndexed(page.collaborators, key = { i, _ -> i }, contentType = { _, _ -> "face" }) { _, c -> Face(c.name, c.role, c.photo) { app.nav.href(c.href ?: "/person/${c.id}") } }
                }
            }
        }
        credits("Movies", page.films, sizes.columns)
        credits("Shows", page.tvShows, sizes.columns)
    }
}

private fun LazyListScope.credits(title: String, items: List<CatalogItem>, columns: Int) {
    if (items.isEmpty()) return
    item(title, "header") { RowHeader("$title (${items.size})", Modifier.padding(top = ABOVE)) }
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
            Box(Modifier.width(sizes.photo).aspectRatio(.75f).clip(RoundedCornerShape(Corners.Panel)).background(LocalCineTheme.current.surface), Alignment.Center) {
                if (p.photo.isNullOrBlank()) Text(initials(p.name), style = MaterialTheme.typography.headlineLarge, color = Tones.Muted)
                else Picture(Pictures.poster(p.photo), p.name, Modifier.fillMaxSize(), align = Alignment.TopCenter, ghost = false)
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Text(p.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall, color = Color.White)
                if (!p.department.isNullOrBlank()) Text(p.department, style = MaterialTheme.typography.titleSmall, color = Color.White)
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
    AnimatedContent(f?.following == true, transitionSpec = { fadeIn(Motion.normal()) togetherWith fadeOut(Motion.quick()) using SizeTransform(clip = false) }, label = "follow") { following ->
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (following) {
                val alerts = f?.notifyEnabled == true
                SideButton("Following", { model.setFollowing(false, app::say) }, icon = Icons.Rounded.Check)
                RoundButton(
                    if (alerts) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsOff, if (alerts) "Turn alerts off" else "Turn alerts on",
                    { model.setAlerts(!alerts, app::say) },
                )
            } else MainButton("Follow", { model.setFollowing(true, app::say) }, icon = Icons.Rounded.Add, enabled = f != null)
        }
    }
}
