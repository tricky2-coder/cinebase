package com.cinebase.feature.search

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Correction
import com.cinebase.core.model.SearchResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class SearchViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val asked = mutableListOf<Pair<String, Int>>()
    private fun item(name: String) = CatalogItem(id = name, title = name, href = "/m/${name.hashCode() and 0xffff}")
    private fun answer(vararg names: String, pages: Int = 1) = SearchResponse(ranked = names.map(::item), pages = pages)
    private fun model(find: suspend (String, Int) -> SearchResponse = { w, _ -> answer(w.ifEmpty { "trending" }) }) =
        SearchViewModel { w, p -> asked += w to p; find(w, p) }

    @Before fun before() = Dispatchers.setMain(dispatcher)
    @After fun after() = Dispatchers.resetMain()

    @Test fun `trending shows before anything is typed, and again after clearing`() = runTest(dispatcher) {
        val m = model(); advanceUntilIdle()
        assertEquals("trending", m.state.value.results.single().title)
        "dune".forEach(m::type); advanceUntilIdle()
        assertEquals("dune", m.state.value.results.single().title)
        m.clear(); advanceUntilIdle()
        assertEquals("trending", m.state.value.results.single().title)
    }

    @Test fun `letters in a row are one request`() = runTest(dispatcher) {
        val m = model(); advanceUntilIdle(); asked.clear()
        "dune".forEach { m.type(it); advanceTimeBy(200) }
        advanceUntilIdle()
        assertEquals(listOf("dune" to 1), asked)
    }

    @Test fun `a slow old answer never replaces a newer one`() = runTest(dispatcher) {
        val m = model { w, _ -> delay(if (w == "du") 5000 else 10); answer(w) }; advanceUntilIdle()
        "du".forEach(m::type); advanceTimeBy(1000)
        "ne".forEach(m::type); advanceUntilIdle()
        assertEquals("dune", m.state.value.results.single().title)
        assertEquals("dune", m.state.value.answered)
    }

    @Test fun `spaces that mean nothing are dropped`() = runTest(dispatcher) {
        val m = model(); advanceUntilIdle()
        " the  night ".forEach(m::type)
        assertEquals("the night ", m.state.value.query)
        m.delete(); m.delete()
        assertEquals("the nigh", m.state.value.query)
    }

    @Test fun `after an error the old results are gone and trying again works`() = runTest(dispatcher) {
        var down = false
        val m = model { w, _ -> if (down) throw IOException("down") else answer(w) }; advanceUntilIdle()
        down = true; "dune".forEach(m::type); advanceUntilIdle()
        assertNotNull(m.state.value.error); assertTrue(m.state.value.results.isEmpty())
        down = false; m.retry(); advanceUntilIdle()
        assertNull(m.state.value.error); assertEquals("dune", m.state.value.results.single().title)
    }

    @Test fun `more pages are added once each, for the corrected words`() = runTest(dispatcher) {
        val m = model { w, p -> if (w.isEmpty()) answer("t") else SearchResponse(ranked = listOf(item("a$p"), item("same")), pages = 2, corrected = Correction(w, "batman").takeIf { p == 1 }) }
        advanceUntilIdle(); "batmanx".forEach(m::type); advanceUntilIdle(); asked.clear()
        m.loadMore(); m.loadMore(); advanceUntilIdle(); m.loadMore(); advanceUntilIdle()
        assertEquals(listOf("batman" to 2), asked)
        assertEquals(listOf("a1", "same", "a2"), m.state.value.results.map { it.title })
        assertEquals("batman", m.state.value.corrected)
    }
}
