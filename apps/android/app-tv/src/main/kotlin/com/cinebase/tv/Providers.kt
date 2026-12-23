package com.cinebase.tv

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import androidx.tv.material3.Button
import androidx.compose.foundation.background
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.*
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject
import com.cinebase.core.model.*
import com.cinebase.core.ui.*
import kotlinx.coroutines.*

// US subscription packages. Only public catalog queries go to JustWatch.
internal data class Provider(val name: String, val logo: String, val packages: String)
internal val providers = listOf(
    Provider("Netflix", "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/e0/ae/ba/e0aebafc-ce8d-c03a-24e2-4170b869db28/AppIcon-0-0-1x_U007epad-0-1-0-sRGB-0-85-220.png/512x512bb.jpg", "nfx"),
    Provider("Prime Video", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/72/40/2a/72402a2e-2d1c-3fdc-8df0-cf763901294a/AppIcon-0-0-1x_U007epad-0-1-0-0-85-220.png/512x512bb.jpg", "amp"),
    Provider("Disney+", "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/0f/82/9c/0f829cae-8083-b346-c954-33ccde053237/AppIcon-0-0-1x_U007emarketing-0-8-0-0-0-85-220.png/512x512bb.jpg", "dnp"),
    Provider("Apple TV+", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a2/74/61/a274610a-1537-0429-df1b-afacfad5a478/tvCalistoga-0-0-1x_U007epad-0-1-0-sRGB-85-220.png/512x512bb.jpg", "atp"),
    Provider("Hulu", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/a8/77/99/a87799ae-08bd-7e07-5fa8-9d85ee57a436/HuluAppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg", "hlu"),
    Provider("HBO Max", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/9f/06/36/9f0636f9-2a00-d362-c93b-7bd6429f32d5/AppIcon-0-0-1x_U007epad-0-1-85-220.png/512x512bb.jpg", "mxx"),
    Provider("Paramount+", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/f9/55/54/f9555407-af3e-ee36-4be4-dee2100b3929/P_U002bAppIcon-0-0-1x_U007emarketing-0-8-0-0-85-220.png/512x512bb.jpg", "ppp,ppe"),
    Provider("Peacock", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/3d/3f/b8/3d3fb81a-4088-0d6e-6986-05ec11838a59/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg", "pct,pcp"),
    Provider("Crunchyroll", "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/8c/1a/2c/8c1a2c0c-e2d3-b1f4-125d-9130f284825c/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg", "cru"),
    Provider("Starz", "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/a7/f6/2a/a7f62aa5-8823-f6cd-a047-109aa168d2a8/AppIcon-0-0-1x_U007epad-0-1-0-85-220.png/512x512bb.jpg", "stz"),
)


private data class Page(val items: List<CatalogItem>, val next: String?)

private fun artwork(path: String, size: String): String? {
    if (!path.startsWith("/")) return null
    return "https://images.justwatch.com" + path.replace("{profile}", size).replace("{format}", "jpg")
}

private fun loadPage(provider: Provider, movies: Boolean, cursor: String?): Page {
    val packages = provider.packages.split(",").joinToString { JSONObject.quote(it) }
    val kind = if (movies) "Movie" else "Show"
    val after = cursor?.let { "after: " + JSONObject.quote(it) }.orEmpty()
    val query = """
        { popularTitles(country: US, first: 20, $after filter: {
            packages: [$packages], objectTypes: [${kind.uppercase()}], monetizationTypes: [FLATRATE]
        }) {
            pageInfo { endCursor hasNextPage }
            edges { node { ... on $kind { content(country: US, language: en) {
                title originalReleaseYear posterUrl externalIds { tmdbId }
                backdrops { backdropUrl } scoring { imdbScore }
            } } } }
        } }
    """.trimIndent()
    val connection = URL("https://apis.justwatch.com/graphql").openConnection() as HttpURLConnection
    val result = try {
        connection.connectTimeout = 7000
        connection.readTimeout = 10000
        connection.requestMethod = "POST"
        connection.setRequestProperty("Content-Type", "application/json")
        connection.doOutput = true
        connection.outputStream.use { it.write(JSONObject().put("query", query).toString().toByteArray()) }
        connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
            .getJSONObject("data").getJSONObject("popularTitles")
    } finally { connection.disconnect() }
    val edges = result.getJSONArray("edges")
    val titles = (0 until edges.length()).mapNotNull { index ->
        val info = edges.optJSONObject(index)?.optJSONObject("node")?.optJSONObject("content") ?: return@mapNotNull null
        val id = info.optJSONObject("externalIds")?.optString("tmdbId")?.toIntOrNull()?.toString() ?: return@mapNotNull null
        val ref = TitleRef(if (movies) TitleSource.MOVIE else TitleSource.TV, id)
        CatalogItem(id = id, href = ref.href, tmdbId = id, title = info.getString("title"),
            type = if (movies) "Movie" else "Series",
            posterUrl = artwork(info.optString("posterUrl"), "s592"),
            backdropUrl = artwork(info.optJSONArray("backdrops")?.optJSONObject(0)?.optString("backdropUrl").orEmpty(), "s1440"),
            releaseYear = info.optInt("originalReleaseYear").takeIf { it > 0 }?.toString(),
            rating = info.optJSONObject("scoring")?.optDouble("imdbScore")?.takeIf { it > 0 })
    }
    val page = result.getJSONObject("pageInfo")
    return Page(titles, page.optString("endCursor").takeIf { page.optBoolean("hasNextPage") && it.isNotBlank() && it != cursor })
}

private class ProviderCatalog(private val provider: Provider) : ViewModel() {
    val rows = mutableStateListOf<CatalogRow>()
    private val cursors = mutableMapOf<Boolean, String?>()
    var loading by mutableStateOf(false)
    var failed by mutableStateOf(false)
    var selected by mutableStateOf<CatalogItem?>(null)
    var more by mutableStateOf(true)

    init { next() }

    fun next() {
        if (loading || !more) return
        loading = true
        failed = false
        viewModelScope.launch {
            try {
                val pages = listOf(false, true).filter { it !in cursors || cursors[it] != null }.map { movies ->
                    val cursor = cursors[movies]
                    async(Dispatchers.IO) { movies to loadPage(provider, movies, cursor) }
                }.awaitAll()
                for ((movies, page) in pages) {
                    cursors[movies] = page.next
                    val label = if (movies) "Movies" else "TV Shows"
                    val items = page.items.distinctBy { it.key }
                    if (items.isNotEmpty()) {
                        val number = rows.count { it.name.startsWith(label) } + 1
                        rows.add(CatalogRow(if (number == 1) label else "$label  ·  $number", items = items))
                        if (selected == null) selected = items.first()
                    }
                }
                more = cursors.values.any { it != null }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { failed = true }
            finally { loading = false }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun ProviderPage(provider: Provider, container: AppContainer, open: (CatalogItem) -> Unit) {
    val vm = viewModel { ProviderCatalog(provider) }
    // Only read focus once on entry. Moving between titles must not rebuild the catalog.
    val initial = remember(vm, vm.rows.isEmpty()) { vm.selected }
    if (initial == null) {
        if (vm.loading) LoadingView() else ErrorView("Couldn’t load this catalog.", vm::next)
        return
    }
    var restore by remember { mutableStateOf(initial.key) }
    var hero by remember { mutableStateOf(initial.backdropUrl) }
    val list = rememberLazyListState()
    val pivot = remember { ShelfPivot(ShelfAnchor) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val header = maxHeight * HeaderFraction
        val shelfHeight = (maxHeight - header) / 2
        Box(Modifier.fillMaxWidth().height(270.dp)) {
            Crossfade(hero, animationSpec = tween(if (LocalReducedMotion.current) 0 else 240), label = "provider backdrop") {
                RemoteImage(it, null, Modifier.fillMaxSize())
            }
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(
                listOf(CineColors.Background, Color.Transparent))).background(Brush.verticalGradient(
                listOf(Color.Transparent, CineColors.Background))))
        }
        RemoteImage(provider.logo, provider.name, Modifier.align(Alignment.TopStart)
            .padding(start = 42.dp, top = header * .22f).size(header * .56f).clip(RoundedCornerShape(14.dp)))
        CompositionLocalProvider(LocalBringIntoViewSpec provides pivot) {
            LazyColumn(Modifier.padding(top = header, start = 20.dp).fillMaxSize(), state = list,
                contentPadding = PaddingValues(bottom = 28.dp)) {
                itemsIndexed(vm.rows, key = { _, row -> row.name }) { index, row ->
                    ShelfViewport(list, index, Modifier.height(shelfHeight)) {
                        HomeShelf(container, row, shelfHeight, restore, { restore = "" }, onBackdrop = { hero = it },
                            onFocus = { item, _ ->
                                vm.selected = item
                                if (index >= vm.rows.lastIndex && !vm.failed) vm.next()
                            }, onOpen = { vm.selected = it; open(it) })
                    }
                }
                item { Text(provider.name + "  ·  US  ·  JustWatch", Modifier.padding(start = 22.dp), fontSize = 11.sp, color = Color.LightGray) }
                if (vm.more) item {
                    if (vm.loading) Text("Loading…", Modifier.padding(22.dp))
                    else Button(onClick = vm::next, modifier = Modifier.padding(22.dp)) {
                        Text(if (vm.failed) "Retry" else "Load more")
                    }
                }
            }
        }
    }
}
