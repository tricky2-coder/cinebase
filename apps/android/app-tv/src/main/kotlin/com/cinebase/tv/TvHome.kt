package com.cinebase.tv

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalContext
import coil.imageLoader
import coil.request.ImageRequest
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import com.cinebase.core.model.*
import com.cinebase.core.ui.*
import com.cinebase.feature.home.HomeViewModel
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.collectLatest

// Leave just enough room for the row heading over the focused card.
internal const val ShelfAnchor = .075f
internal const val HeaderFraction = .19f

@OptIn(ExperimentalFoundationApi::class)
internal class ShelfPivot(private val fraction: Float) : BringIntoViewSpec {
    override val scrollAnimationSpec: AnimationSpec<Float> = tween(210, easing = LinearOutSlowInEasing)
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val anchor = minOf(containerSize * fraction, (containerSize - size).coerceAtLeast(0f))
        return offset - anchor
    }
}

/**
 * Stable lazy-list keys: [base] of each entry, with a counter added only to repeats, so keys stay
 * unique without depending on position.
 */
internal fun <T> uniqueKeys(entries: List<T>, base: (T) -> String): List<String> {
    val seen = HashMap<String, Int>()
    return entries.map { entry ->
        val key = base(entry)
        val n = (seen[key] ?: 0) + 1
        seen[key] = n
        if (n == 1) key else "$key#$n"
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun TvHome(container: AppContainer, onOpen: (CatalogItem) -> Unit, onPlay: (PlayRequest) -> Unit,
           menuOpen: Boolean, onNav: () -> Unit, onProvider: (Int) -> Unit, rememberFocus: (FocusRequester) -> Unit) {
    val vm = viewModel { HomeViewModel(container.catalog) }
    val home by vm.home.collectAsStateWithLifecycle()
    val personal by vm.personal.collectAsStateWithLifecycle()
    val browseArt = remember { mutableStateOf<String?>(null) }
    val verticalPivot = remember { ShelfPivot(ShelfAnchor) }
    LaunchedEffect(Unit) { vm.refreshPersonal() }
    val data = home.data
    if (data == null || (data.hero.isEmpty() && data.rows.none { it.items.isNotEmpty() } && personal.isEmpty())) {
        if (home.loading) LoadingView() else ErrorView(home.error?.userMessage() ?: "No titles available", vm::load)
        return
    }
    val rows = remember(data, personal) {
        val catalog = (data.hero + data.rows.flatMap { it.items }).associateBy { it.key }
        val enriched = personal.map { row ->
            row.copy(items = row.items.map { card ->
                val match = catalog[card.key]
                card.copy(backdropUrl = card.backdropUrl ?: match?.backdropUrl,
                    releaseYear = card.releaseYear ?: match?.releaseYear, rating = card.rating ?: match?.rating)
            })
        }
        (enriched + data.rows).sortedByDescending { it.name == "Trending This Week" }.map { it.copy(items = it.items.filter { item -> item.ref != null }) }
            .filter { it.items.isNotEmpty() }
            .map { row ->
                if (row.name == "Trending This Week" && row.items.size >= 10)
                    row.copy(name = "Top 10 This Week", items = row.items.take(10))
                else if (row.name.startsWith("Top Rated") && row.items.size >= 10)
                    row.copy(name = row.name.replaceFirst("Top Rated", "Top 10 · Highest Rated"), items = row.items.take(10))
                else row
            }
    }
    val rowKeys = remember(rows) { uniqueKeys(rows) { "row:${it.name}" } }
    val slides = remember(data) {
        val weekly = data.rows.firstOrNull { it.name == "Trending This Week" }?.items.orEmpty()
        (weekly + data.hero + data.rows.flatMap { it.items }).filter { it.ref != null }
            .distinctBy { it.key }.take(10)
    }
    val reduced = LocalReducedMotion.current
    val playFocus = remember { FocusRequester() }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var browsing by rememberSaveable { mutableStateOf(false) }
    var index by rememberSaveable { mutableIntStateOf(0) }
    var active by remember { mutableStateOf(false) }
    var pause by remember { mutableLongStateOf(0L) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var restoreRow by rememberSaveable { mutableStateOf<String?>(null) }
    // Read once on entry so the outgoing page cannot consume its own Back target.
    var returning by remember { mutableStateOf(vm.restoreKey) }
    val slide = slides.getOrNull(index.mod(slides.size.coerceAtLeast(1)))

    fun toHero() {
        browsing = false
        restoreRow = null
        vm.onRestored()
        scope.launch {
            list.scrollToItem(0)
            withFrameNanos { }
            // If the hero's Play isn't attached (yet), skip rather than crash
            runCatching { playFocus.requestFocus() }
        }
    }
    LaunchedEffect(Unit) {
        if (slide != null && (!browsing || returning == null ||
                rows.none { it.name == restoreRow && it.items.any { card -> card.key == returning } })) toHero()
    }
    BackHandler(!menuOpen && browsing && slide != null) { toHero() }
    val timer = remember { mutableFloatStateOf(0f) }
    LaunchedEffect(active, browsing, pause, busy, reduced, slides, menuOpen) {
        timer.floatValue = 0f
        if (menuOpen) return@LaunchedEffect
        if (!reduced && active && !browsing && !busy && slides.size > 1) {
            while (isActive) {
                val start = withFrameNanos { it }
                do {
                    timer.floatValue = withFrameNanos { ((it - start) / 5_600_000_000f).coerceIn(0f, 1f) }
                } while (timer.floatValue < 1f)
                timer.floatValue = 0f
                index = (index + 1) % slides.size
            }
        }
    }
    LaunchedEffect(notice) { delay(2600); notice = null }
    val saved by container.library.watchlistIds.collectAsStateWithLifecycle()
    var detail by remember(slide) { mutableStateOf<TitleDetail?>(null) }
    LaunchedEffect(slide, browsing) {
        if (!browsing) slide?.ref?.let { ref ->
            delay(350)
            withContext(Dispatchers.IO) { container.catalog.prefetchTitle(ref) }
            detail = container.catalog.cachedTitle(ref)
        }
    }
    fun act(play: Boolean) {
        val ref = slide?.ref ?: return
        if (busy) return
        busy = true
        scope.launch {
            try {
                val d = detail ?: withContext(Dispatchers.IO) { container.catalog.title(ref) }
                detail = d
                if (play) {
                    val p = d.historyKey()?.let { container.library.progress(it) }
                    onPlay(PlayRequest(ref, d, p?.season ?: d.seasons?.firstOrNull()?.n,
                        p?.episode ?: if (d.isSeries) 1 else null, p?.progressSeconds))
                } else {
                    val key = d.watchlistKey() ?: error("Missing list ID")
                    val item = d.item
                    container.library.toggle(key, ref.href, item.title, item.posterUrl, item.releaseYear, item.rating)
                    vm.refreshPersonal()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                notice = if (play) "Playback unavailable" else "Couldn’t update My List"
            } finally { busy = false }
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val shelfHeight = maxHeight * ((1f - HeaderFraction) / 2)
        val top by animateDpAsState(if (browsing) maxHeight * HeaderFraction else maxHeight * .695f, tween(if (reduced) 0 else 320), label = "shelves")
        HomeArtwork(browsing, browseArt, slide, slides, index, reduced)
        if (!browsing) Column(Modifier.padding(start = 86.dp).width(maxWidth * .49f).height(top - 10.dp),
            verticalArrangement = Arrangement.Bottom) {
            AnimatedContent(slide, transitionSpec = {
                val ms = if (reduced) 0 else 260
                (fadeIn(tween(ms)) + slideInHorizontally(tween(ms)) { -it / 22 }) togetherWith fadeOut(tween(ms / 2))
            }, label = "title") { item ->
                Column {
                    if (item != null) {
                        val rank = rows.firstOrNull { it.name == "Top 10 This Week" }?.items?.indexOfFirst { it.key == item.key } ?: -1
                        if (rank >= 0) Text("#${rank + 1} THIS WEEK", fontWeight = FontWeight.Bold,
                            fontSize = 11.sp, letterSpacing = 1.sp, modifier = Modifier.padding(bottom = 6.dp))
                        Text(item.title, fontSize = 32.sp,
                            lineHeight = 36.sp, fontWeight = FontWeight.Black,
                            maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Row(Modifier.padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            item.rating?.let { Text("★ %.1f".format(it), color = Color(0xFFFFD479), fontSize = 12.sp) }
                            Text(listOfNotNull(item.releaseYear, item.type, item.genre?.takeIf(String::isNotBlank))
                                .joinToString("   •   "), fontSize = 12.sp, maxLines = 1)
                        }
                        item.synopsis?.takeIf(String::isNotBlank)?.let {
                            Text(it, maxLines = 2, fontSize = 12.sp, lineHeight = 17.sp,
                                color = Color(0xFFDDDEE4), overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            if (slide != null) {
                val inList = detail?.watchlistKey()?.joined in saved
                Row(Modifier.padding(top = 18.dp, bottom = 14.dp).onFocusChanged { active = it.hasFocus }
                    .onPreviewKeyEvent {
                        if (it.type != KeyEventType.KeyDown) false else {
                            pause++
                            if (it.key == Key.DirectionUp) { onNav(); true } else false
                        }
                    }.focusGroup(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FeatureButton("Play", Icons.Default.PlayArrow, Modifier.focusRequester(playFocus).onFocusChanged { if (it.isFocused) rememberFocus(playFocus) }
                        .onPreviewKeyEvent {
                            if (it.type == KeyEventType.KeyDown && it.key == Key.DirectionLeft) {
                                onNav()
                                true
                            } else false
                        }) { act(true) }
                    FeatureButton(if (inList) "In My List" else "My List", if (inList) Icons.Default.Check else Icons.Default.Add) { act(false) }
                    FeatureButton("Details", null, Modifier.onPreviewKeyEvent {
                        if (it.type == KeyEventType.KeyDown && it.key == Key.DirectionRight) {
                            if (!busy) index = (index + 1) % slides.size
                            true
                        } else false
                    }) { onOpen(slide) }
                }
            }
        }
        if (!browsing) Row(Modifier.align(Alignment.TopEnd).padding(end = 44.dp, top = top - 48.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            slides.indices.forEach { i ->
                val selected = slides[i] == slide
                val width by animateDpAsState(if (selected) 24.dp else 5.dp,
                    tween(if (reduced) 0 else 220), label = "slide marker")
                Canvas(Modifier.size(width, 5.dp).clip(RoundedCornerShape(50))) {
                    drawRect(Color.White.copy(alpha = .36f))
                    val fraction = when {
                        !selected -> 0f
                        reduced || !active || busy || menuOpen || slides.size == 1 -> 1f
                        else -> timer.floatValue
                    }
                    if (selected) drawRect(Color.White, size = size.copy(width = size.height +
                        (size.width - size.height) * fraction))
                }
            }
        }
        CompositionLocalProvider(LocalBringIntoViewSpec provides verticalPivot) {
            LazyColumn(Modifier.padding(top = top, start = 64.dp).fillMaxSize(), state = list) {
                item(key = "providers") {
                    ShelfViewport(list, 0) {
                        Text("Browse by Provider", Modifier.padding(start = 22.dp), fontSize = 17.sp, fontFamily = FontFamily.SansSerif, letterSpacing = (-.4).sp, fontWeight = FontWeight.Bold)
                        LazyRow(Modifier.fillMaxWidth().onPreviewKeyEvent {
                            if (it.type == KeyEventType.KeyDown && it.key == Key.DirectionUp && slide != null) {
                                toHero(); true
                            } else false
                        }, contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            itemsIndexed(providers) { i, provider ->
                                val focus = remember { FocusRequester() }
                                var selected by remember { mutableStateOf(false) }
                                val shape = RoundedCornerShape(14.dp)
                                val zoom by animateFloatAsState(if (selected && !reduced) CardFocusScale else 1f,
                                    tween(if (reduced) 0 else 165), label = "provider")
                                Column(Modifier.width(74.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                    Box(Modifier.size(66.dp).focusRequester(focus)
                                        .onFocusChanged {
                                            selected = it.isFocused
                                            if (selected) rememberFocus(focus)
                                        }.graphicsLayer { scaleX = zoom; scaleY = zoom }
                                        .clip(shape).background(CineColors.SurfaceRaised)
                                        .border(if (selected) 2.dp else 1.dp, Color.White.copy(if (selected) 1f else .18f), shape)
                                        .clickable { onProvider(i) }, contentAlignment = Alignment.Center) {
                                        RemoteImage(provider.logo,
                                            provider.name, Modifier.fillMaxSize())
                                    }
                                    Text(provider.name, fontSize = 11.sp, lineHeight = 14.sp,
                                        modifier = Modifier.padding(top = 7.dp), maxLines = 1,
                                        color = if (selected) Color.White else Color.LightGray)
                                }
                            }
                        }
                    }
                }
                // Key rows by name, not position: a personal row appearing or leaving above must not
                // rebuild (and unfocus) every row below it.
                itemsIndexed(rows, key = { i, _ -> rowKeys[i] }) { index, row ->
                    ShelfViewport(list, index + 1, Modifier.height(shelfHeight)) {
                        HomeShelf(container, row, shelfHeight, if (restoreRow == row.name) returning else null, { returning = null; vm.onRestored() },
                            onBackdrop = { browseArt.value = it },
                            onFocus = { item, focus -> rememberFocus(focus); browsing = true; vm.onFocused(item) },
                            onOpen = { restoreRow = row.name; vm.onOpened(it); onOpen(it) })
                    }
                }
            }
        }
        val message = notice ?: if (busy) "Loading…" else if (home.fromCache && home.error != null) "Offline" else null
        if (message != null) Text(message, Modifier.align(Alignment.BottomCenter).padding(18.dp)
            .background(CineColors.Surface, RoundedCornerShape(8.dp)).padding(12.dp))
    }
}

// Fade each rail into the artwork before its posters reach the viewport's hard clip.
// Only the layer observes scroll offsets. Moving vertically never recomposes the cards.
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun ShelfViewport(list: LazyListState, index: Int, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val pivot = remember { ShelfPivot(.30f) }
    val density = LocalDensity.current
    val opacity by remember(list, index, density) {
        val fadeDistance = with(density) { 32.dp.toPx() }
        derivedStateOf {
            val offset = list.layoutInfo.visibleItemsInfo.firstOrNull { it.index == index }?.offset
            if (offset == null) 0f else (1f + offset / fadeDistance).coerceIn(0f, 1f)
        }
    }
    Column(modifier.drawWithContent { if (opacity > 0f) drawContent() }
        .graphicsLayer { alpha = opacity }) {
        CompositionLocalProvider(LocalBringIntoViewSpec provides pivot, content = content)
    }
}

@Composable
internal fun BrowseBackdrop(url: String?, modifier: Modifier, alignment: Alignment = Alignment.TopCenter) {
    // Blend just the incoming bitmap, without two translucent 4K compositing layers.
    // Hold the previous image until Coil supplies a complete replacement.
    val context = LocalContext.current
    val reduced = LocalReducedMotion.current
    var base by remember { mutableStateOf<ImageBitmap?>(null) }
    var incoming by remember { mutableStateOf<ImageBitmap?>(null) }
    val blend = remember { Animatable(0f) }
    LaunchedEffect(url, reduced) {
        if (url == null) return@LaunchedEffect
        val result = context.imageLoader.execute(ImageRequest.Builder(context)
            .data(url).size(1280, 720).build())
        val bitmap = (result.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap ?: return@LaunchedEffect
        val next = bitmap.asImageBitmap()
        if (base != null && !reduced) {
            blend.snapTo(0f)
            incoming = next
            try {
                blend.animateTo(1f, tween(230))
            } finally {
                // If focus changes during the dissolve, retain the more visible image.
                if (blend.value >= .5f) base = next
                incoming = null
            }
        } else {
            base = next
        }
    }
    // Read all animation state in draw. Crop the source to the visible strip
    // rather than scaling a full-screen texture into a clipped 4K layer.
    Canvas(modifier) {
        val dst = IntSize(size.width.toInt(), size.height.toInt())
        if (dst.width == 0 || dst.height == 0) return@Canvas
        fun drawBackdrop(image: ImageBitmap, opacity: Float) {
            val original = IntSize(image.width, image.height)
            val scale = minOf(image.width / size.width, image.height / size.height)
            val crop = IntSize((size.width * scale).toInt().coerceIn(1, image.width),
                (size.height * scale).toInt().coerceIn(1, image.height))
            drawImage(image, srcOffset = alignment.align(crop, original, layoutDirection),
                srcSize = crop, dstSize = dst, alpha = opacity)
        }
        base?.let { drawBackdrop(it, 1f) }
        incoming?.let { drawBackdrop(it, blend.value) }
    }
}

@Composable
private fun HomeArtwork(browsing: Boolean, browseArt: State<String?>, slide: CatalogItem?,
                        slides: List<CatalogItem>, index: Int, reduced: Boolean) {
    val context = LocalContext.current
    val heroUrl = Images.hero(slide?.backdropUrl ?: slide?.posterUrl)
    var artwork by remember { mutableStateOf(heroUrl) }
    LaunchedEffect(heroUrl, browsing, index, slides) {
        suspend fun warm(url: String?) {
            if (url != null) context.imageLoader.execute(ImageRequest.Builder(context)
                .data(url).size(1280, 720).build())
        }
        if (browsing || heroUrl == null) return@LaunchedEffect
        warm(heroUrl)
        artwork = heroUrl
        if (slides.size > 1) {
            val next = slides[(index + 1) % slides.size]
            warm(Images.hero(next.backdropUrl ?: next.posterUrl))
        }
    }
    Box(Modifier.fillMaxWidth().fillMaxHeight(if (browsing) .48f else 1f)) {
        if (browsing) {
            BrowseBackdrop(browseArt.value ?: artwork, Modifier.fillMaxSize())
        } else AnimatedContent(artwork, transitionSpec = {
            val ms = if (reduced) 0 else 520
            (fadeIn(tween(ms)) + scaleIn(tween(ms), initialScale = if (reduced) 1f else 1.035f))
                .togetherWith(fadeOut(tween(ms / 5, delayMillis = ms * 4 / 5)))
        }, label = "hero") { url ->
            coil.compose.AsyncImage(remember(url) { ImageRequest.Builder(context).data(url)
                .size(1280, 720).build() }, null, Modifier.fillMaxSize(),
                alignment = Alignment.Center, contentScale = ContentScale.Crop)
        }
        if (!browsing) Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(
            0f to Color(0xF509090D), .52f to Color(0xB809090D), .90f to Color.Transparent)))
        val shade = if (browsing) Brush.verticalGradient(
            0f to Color(0x3909090D), .20f to Color.Transparent,
            .46f to Color(0x9709090D), 1f to CineColors.Background
        ) else Brush.verticalGradient(
            0f to Color(0xB509090D), .24f to Color.Transparent, .88f to CineColors.Background
        )
        Box(Modifier.fillMaxSize().background(shade))
    }
}

@Composable
private fun FeatureButton(label: String, icon: ImageVector?, modifier: Modifier = Modifier, click: () -> Unit) {
    var focused by remember { mutableStateOf(false) }

    val tint = if (focused) Color.Black else Color.White
    Row(modifier.onFocusChanged { focused = it.isFocused }
        .clip(RoundedCornerShape(22.dp)).background(if (focused) Color.White else Color(0xB53B3C45))
        .clickable(onClick = click).padding(horizontal = 17.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (icon != null) Icon(icon, label, Modifier.size(18.dp), tint = tint)
        if (label == "Play" || icon == null) Text(label, color = tint, fontWeight = FontWeight.Bold, fontSize = 12.sp)
    }
}

private fun CatalogItem.landscapeUrl(): String? = Images.hero(backdropUrl)
    ?.takeUnless { it == Images.hero(posterUrl) || "/coverImage/" in it }

// History records often contain just a poster. Resolve only the visible resume cards and focused posters.
@Composable
private fun shelfArtwork(container: AppContainer, item: CatalogItem): CatalogItem {
    val ref = item.ref ?: return item
    if (item.landscapeUrl() != null) return item
    val resolved by produceState<TitleInfo?>(container.catalog.cachedTitle(ref)?.item, ref) {
        if (value == null) {
            withContext(Dispatchers.IO) { container.catalog.prefetchTitle(ref) }
            value = container.catalog.cachedTitle(ref)?.item
        }
    }
    return resolved?.let { item.copy(backdropUrl = it.backdropUrl, rating = item.rating ?: it.rating,
        releaseYear = item.releaseYear ?: it.releaseYear) } ?: item
}

@Composable
internal fun HomeShelf(container: AppContainer, row: CatalogRow, shelfHeight: Dp, restore: String?, restored: () -> Unit, onBackdrop: (String) -> Unit,
                      onFocus: (CatalogItem, FocusRequester) -> Unit, onOpen: (CatalogItem) -> Unit) {
    val state = rememberLazyListState()
    // A held key can repeat more slowly than a single focus animation.
    // Share the last arrival across the row without invalidating its other cards.
    val lastArrival = remember(row.name) { mutableLongStateOf(0L) }
    val resume = row.name.equals("Continue Watching", ignoreCase = true)
    val ranked = row.name.contains("Top 10", ignoreCase = true)
    val context = LocalContext.current
    val pixels = LocalDensity.current
    // One half-viewport per row, including its heading, focus ring and caption.
    val cardHeight = (shelfHeight - 68.dp).coerceAtLeast(84.dp)
    val landscapeWidth = cardHeight * (16f / 9f)
    val cardWidth = if (resume) landscapeWidth else cardHeight * (2f / 3f)
    val imageWidth = with(pixels) { cardWidth.roundToPx() }
    val imageHeight = with(pixels) { cardHeight.roundToPx() }
    // Keep a small look-ahead on the active row only. Cancel obsolete loads after
    // reversing direction or leaving the row, and decode at the displayed size.
    val rowActive = remember { mutableStateOf(false) }
    LaunchedEffect(state, row.items, resume, imageWidth, imageHeight) {
        snapshotFlow {
            if (!rowActive.value) null else {
                val visible = state.layoutInfo.visibleItemsInfo
                if (state.lastScrolledBackward) visible.firstOrNull()?.index?.let { it - 1 }
                else visible.lastOrNull()?.index?.let { it + 1 }
            }
        }.collectLatest { index ->
            val next = index?.let(row.items::getOrNull) ?: return@collectLatest
            val path = if (resume) {
                val ref = next.ref ?: return@collectLatest
                next.landscapeUrl() ?: withContext(Dispatchers.IO) {
                    container.catalog.prefetchTitle(ref)
                    container.catalog.cachedTitle(ref)?.item?.backdropUrl
                }
            } else next.posterUrl
            // Same URL as the card itself draws, so this warms the right cache entry
            val url = (if (resume) Images.backdrop(path) else Images.poster(path)) ?: return@collectLatest
            context.imageLoader.execute(ImageRequest.Builder(context).data(url)
                .size(imageWidth, imageHeight).scale(coil.size.Scale.FILL).build())
        }
    }
    val target = remember { FocusRequester() }
    val selected = row.items.indexOfFirst { it.key == restore }
    val itemKeys = remember(row.items) { uniqueKeys(row.items) { it.ref?.key ?: it.href ?: it.key } }
    LaunchedEffect(restore) {
        if (selected >= 0) {
            if (state.layoutInfo.visibleItemsInfo.none { it.index == selected }) state.scrollToItem(selected)
            withFrameNanos { }
            // The card may not be attached yet (row still settling): skip rather than crash
            runCatching { target.requestFocus() }
            restored()
        }
    }
    Text(row.name, Modifier.padding(start = 22.dp), fontSize = 16.sp, lineHeight = 21.sp, maxLines = 1, fontFamily = FontFamily.SansSerif, letterSpacing = (-.4).sp, fontWeight = FontWeight.Bold)
    LazyRow(Modifier.fillMaxWidth().onFocusChanged { rowActive.value = it.hasFocus }.focusGroup(),
        state = state, contentPadding = PaddingValues(horizontal = 22.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        // Keyed by title, so a card keeps its state (and focus) when the row's contents shift
        itemsIndexed(row.items, key = { i, _ -> itemKeys[i] }) { i, item ->
            val interaction = remember { MutableInteractionSource() }
            val hovered by interaction.collectIsHoveredAsState()
            var hasFocus by remember { mutableStateOf(false) }
            // Read transient focus in draw and snapshotFlow only. Fast repeats should
            // move the outline without recomposing/reloading every tile they pass.
            val focused by remember { derivedStateOf { hasFocus || hovered } }
            val reduced = LocalReducedMotion.current
            // Keep motion continuous even at the ends of a rail, where the list
            // can no longer scroll. Drive only the existing layer and outline.
            val focusMotion = remember(item.key) { Animatable(0f) }
            var resting by remember(item.key) { mutableStateOf(false) }
            LaunchedEffect(item.key, reduced) {
                snapshotFlow { focused }.collectLatest { current ->
                    coroutineScope {
                        val target = if (current) 1f else 0f
                        if (reduced) focusMotion.snapTo(target)
                        else if (focusMotion.value != target) launch {
                            focusMotion.animateTo(target, tween(if (current) 185 else 115, easing = LinearOutSlowInEasing))
                        }
                        if (current && !reduced) {
                            val now = android.os.SystemClock.uptimeMillis()
                            val interval = now - lastArrival.longValue
                            lastArrival.longValue = now
                            delay(if (interval < 260) 160 else 110)
                        }
                        resting = current
                    }
                }
            }
            val reveal by animateFloatAsState(if (resting) 1f else 0f,
                tween(if (reduced) 0 else if (resting) 175 else 100), label = "card focus")
            // Request wide artwork only after settling. Keep it through the closing tween.
            val art = if (resume || resting) key(item.key) { shelfArtwork(container, item) } else item
            val density = LocalDensity.current
            var wideUrl by remember(item.key) { mutableStateOf<String?>(null) }
            var ready by remember(item.key) { mutableStateOf(false) }
            LaunchedEffect(resting, art.backdropUrl) {
                if (!resume) {
                    if (!resting && wideUrl != null) delay(250)
                    val next = if (resting) art.landscapeUrl() else null
                    if (next != wideUrl) {
                        ready = false
                        wideUrl = next
                    }
                }
            }
            val expanded = resting && ready && !resume
            LaunchedEffect(resting, ready, art.backdropUrl) {
                if (resting && (resume || ready)) {
                    art.landscapeUrl()?.let(onBackdrop)
                    if (!resume) {
                        delay(300)
                        for (adjacent in listOf(i + 1, i - 1)) {
                            val url = row.items.getOrNull(adjacent)?.landscapeUrl() ?: continue
                            context.imageLoader.enqueue(ImageRequest.Builder(context).data(url).size(1280, 720).build())
                        }
                    }
                }
            }
            val expand by animateFloatAsState(if (expanded) 1f else 0f,
                tween(if (reduced) 0 else if (expanded) 230 else 190, easing = FastOutSlowInEasing), label = "poster expansion")
            val extraWidth = landscapeWidth - cardWidth
            LaunchedEffect(expanded) {
                if (!expanded) return@LaunchedEffect
                if (state.isScrollInProgress) snapshotFlow { state.isScrollInProgress }.first { !it }
                val layout = state.layoutInfo
                val cell = layout.visibleItemsInfo.firstOrNull { it.index == i } ?: return@LaunchedEffect
                val overflow = cell.offset + cell.size + with(density) { extraWidth.toPx() * (1f - expand) } -
                    (layout.viewportEndOffset - layout.afterContentPadding)
                if (overflow > 0) state.animateScrollBy(overflow, tween(if (reduced) 0 else 230, easing = FastOutSlowInEasing))
            }
            val cardFocus = remember { FocusRequester() }
            val cardShape = remember { RoundedCornerShape(8.dp) }
            Row(verticalAlignment = Alignment.Top) {
                if (ranked) {
                    val number = (i + 1).toString()
                    val width = cardHeight * (if (i == 9) .54f else if (i == 0) .22f else .27f)
                    val paint = remember(i, density, cardHeight) {
                        android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                            typeface = android.graphics.Typeface.create("sans-serif-black", android.graphics.Typeface.NORMAL)
                            textSize = with(density) { cardHeight.toPx() * .66f }
                            textScaleX = minOf(1f, with(density) { (width + 16.dp).toPx() } / measureText(number))
                            strokeWidth = with(density) { 2.dp.toPx() }
                        }
                    }
                    Canvas(Modifier.width(width).height(cardHeight)) {
                        val canvas = drawContext.canvas.nativeCanvas
                        val baseline = size.height - 3.dp.toPx()
                        paint.style = android.graphics.Paint.Style.STROKE
                        paint.color = if (focused) 0xffeeeeee.toInt() else 0xff94949c.toInt()
                        canvas.drawText(number, 0f, baseline, paint)
                        paint.style = android.graphics.Paint.Style.FILL
                        paint.color = CineColors.Background.toArgb()
                        canvas.drawText(number, 0f, baseline, paint)
                    }
                }
                Column(Modifier.layout { measurable, constraints ->
                    val w = cardWidth + extraWidth * expand
                    val child = measurable.measure(constraints.copy(minWidth = w.roundToPx(), maxWidth = w.roundToPx()))
                    layout(child.width, child.height) { child.placeRelative(0, 0) }
                }) {
                    Box(Modifier.fillMaxWidth().height(cardHeight)
                        .then(if (i == selected) Modifier.focusRequester(target) else Modifier)
                        .focusRequester(cardFocus).onFocusChanged { hasFocus = it.isFocused; if (hasFocus) onFocus(item, cardFocus) }
                        .clickable(interactionSource = interaction, indication = null) { onOpen(item) }
                        .graphicsLayer {
                            // Same zoom as every other card in the app (Continue Watching included)
                            val scale = if (reduced) 1f else 1f + focusMotion.value * (CardFocusScale - 1f)
                            scaleX = scale
                            scaleY = scale
                            shape = cardShape
                            clip = true
                        }
                        .drawWithContent {
                            drawContent()
                            if (focused || focusMotion.value > 0f) {
                                val inset = (.75f + .3f * focusMotion.value).dp.toPx()
                                val opacity = if (focused) 1f else focusMotion.value
                                drawRoundRect(Color.White.copy(alpha = opacity), Offset(inset, inset),
                                    Size(size.width - 2 * inset, size.height - 2 * inset),
                                    CornerRadius(7.dp.toPx()), style = Stroke(2 * inset))
                            }
                        }
                    ) {
                        // Measure the artwork once. Animate the viewport, never the image or text layout.
                        Box(Modifier.requiredSize(landscapeWidth, cardHeight), contentAlignment = Alignment.Center) {
                            // Posters at poster size (w342) like every other screen; w780 only for landscape art
                            val image = remember(art, resume) {
                                if (resume) Images.backdrop(art.landscapeUrl()) else Images.poster(item.posterUrl)
                            }
                            val model = remember(image, item, imageWidth, imageHeight) {
                                val fallback = if (resume) Images.poster(item.posterUrl) else Images.hero(item.backdropUrl)
                                ImageRequest.Builder(context).data(image ?: fallback)
                                    .size(imageWidth, imageHeight).crossfade(false).build()
                            }
                            val placeholder = remember { ColorPainter(CineColors.SurfaceRaised) }
                            coil.compose.AsyncImage(model, item.title,
                                Modifier.requiredSize(cardWidth, cardHeight).drawWithContent {
                                    if (expand < 1f) drawContent()
                                },
                                placeholder = placeholder, error = placeholder,
                                contentScale = if (image == null) ContentScale.Fit else ContentScale.Crop)
                            wideUrl?.let { url ->
                                coil.compose.AsyncImage(remember(url) { ImageRequest.Builder(context)
                                    .data(url).size(1280, 720).build() }, null,
                                    Modifier.fillMaxSize().graphicsLayer { alpha = expand; compositingStrategy = CompositingStrategy.ModulateAlpha },
                                    contentScale = ContentScale.Crop, onSuccess = { ready = true })
                            }
                            val overlayVisible by remember { derivedStateOf { reveal > 0f } }
                            if (resting || overlayVisible) {
                                Column(Modifier.fillMaxSize().graphicsLayer {
                                    alpha = reveal
                                    compositingStrategy = CompositingStrategy.ModulateAlpha
                                }
                                    .background(Color.Black.copy(.57f)).padding(horizontal = 7.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center) {
                                    Icon(Icons.Default.PlayArrow, null, Modifier.size(34.dp)
                                        .background(Color.White, RoundedCornerShape(50)).padding(6.dp), tint = Color.Black)
                                    Text(item.title, Modifier.widthIn(max = (if (ready) landscapeWidth else cardWidth) - 14.dp).padding(top = 7.dp), fontSize = 11.sp,
                                        lineHeight = 14.sp, letterSpacing = (-.2).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                                        maxLines = if (resume) 2 else 3, overflow = TextOverflow.Ellipsis)
                                    val info = art
                                    Row(Modifier.padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                        info.releaseYear?.let { Text(it, color = Color.LightGray, fontSize = 10.sp) }
                                        info.rating?.let { Text("★ %.1f".format(it), color = Color(0xFFFFD454), fontSize = 10.sp) }
                                    }
                                }
                            }
                        }
                        item.progressFraction?.let { fraction ->
                            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(5.dp).background(Color.DarkGray)) {
                                Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(CineColors.Accent))
                            }
                        }
                    }
                    Text(item.title, Modifier.width(cardWidth).padding(top = 7.dp).graphicsLayer { alpha = 1f - reveal }, fontSize = 11.sp, maxLines = 1,
                        fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, letterSpacing = (-.15).sp,
                        overflow = TextOverflow.Ellipsis, color = Color.LightGray)
                }
            }
        }
    }
}
