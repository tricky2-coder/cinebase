package com.cinebase.mobile.home

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.R
import com.cinebase.mobile.Routes
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Tones

/** Height of [TabTopBar] below the status bar. */
val TOP_BAR = 56.dp

/**
 * The bar on top of every tab: the CineBase mark (or the tab's [title]), the calendar and your picture. Lies over the
 * page, clear at first and solid once the page has [scrolled] under it. Its lower edge is soft, so it cuts no line through the artwork.
 */
@Composable
fun TabTopBar(title: String?, scrolled: Boolean) {
    val app = LocalApp.current
    val margin = LocalSizes.current.margin
    val back = MaterialTheme.colorScheme.background
    val solid = animateFloatAsState(if (scrolled) 1f else 0f, Motion.normal(), label = "bar")
    Row(
        Modifier.fillMaxWidth()
            .drawWithCache {
                val all = Size(size.width, size.height + 20.dp.toPx())
                val shade = Brush.verticalGradient(0f to back.copy(alpha = .98f), .72f to back.copy(alpha = .96f), 1f to back.copy(alpha = 0f), endY = all.height)
                onDrawBehind { if (solid.value > 0f) drawRect(shade, size = all, alpha = solid.value) }
            }
            .windowInsetsPadding(WindowInsets.statusBars.union(WindowInsets.displayCutout).only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            .heightIn(min = TOP_BAR).padding(start = margin, end = margin - 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (title == null) Mark(Modifier.semantics { contentDescription = "CineBase" })
        else Text(title, Modifier.semantics { heading() }.weight(1f), style = MaterialTheme.typography.headlineSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (title == null) Box(Modifier.weight(1f))
        IconButton(onClick = { app.nav.page(Routes.CALENDAR) }) { Icon(Icons.Rounded.CalendarMonth, "Calendar", tint = Color.White) }
        ProfileButton()
    }
}

/** ic_mark is padded for the launcher: most of it stays outside these bounds. */
@Composable
private fun Mark(modifier: Modifier) {
    Box(modifier.size(42.dp, 32.dp), contentAlignment = Alignment.Center) {
        Icon(painterResource(R.drawable.ic_mark), null, Modifier.requiredSize(92.dp).offset(x = (-1).dp), tint = LocalCineTheme.current.accent)
    }
}

@Composable
private fun ProfileButton() {
    val app = LocalApp.current
    val unread by app.container.people.unreadCount.collectAsStateWithLifecycle()
    val avatar = app.container.resolve(app.session.profile.avatar)
    val label = when (unread) { 0 -> "Profile, lists and settings"; 1 -> "Profile, lists and settings, 1 new notification"; else -> "Profile, lists and settings, $unread new notifications" }
    Box(
        Modifier.size(48.dp).clip(CircleShape).clickable(role = Role.Button) { app.profileSheet = true }.semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(Tones.Fill), contentAlignment = Alignment.Center) {
            if (avatar == null) Icon(Icons.Rounded.Person, null, tint = Color.White, modifier = Modifier.size(20.dp))
            else Picture(avatar, null, Modifier.fillMaxSize(), ghost = false)
        }
        if (unread > 0) Box(Modifier.align(Alignment.TopEnd).padding(7.dp).size(10.dp).background(MaterialTheme.colorScheme.background, CircleShape).padding(1.dp).background(Color(0xFFFF4545), CircleShape))
    }
}
