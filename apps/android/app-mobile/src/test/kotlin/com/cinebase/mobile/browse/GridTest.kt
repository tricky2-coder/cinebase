package com.cinebase.mobile.browse

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.ItemsPage
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class GridTest {
    private fun cards(vararg ids: Int) = ids.map { CatalogItem(id = "$it", href = "/m/$it") }
    private val Grid.ids get() = state.value.items.map { it.id!!.toInt() }
    private val q = mapOf("q" to "one")

    @Test fun `cards are never there twice`() {
        assertEquals(listOf("1", "2", "3"), cards(1, 2).plusNew(cards(2, 3, 3)).map { it.id })
        // The same number is another title as a show
        assertEquals(2, cards(1).plusNew(listOf(CatalogItem(id = "1", href = "/tv/1"))).size)
    }

    @Test fun `pages are added until the last`() = runTest {
        val grid = Grid(this) { _, p -> ItemsPage(items = cards(p, p + 1), pages = 2) }
        grid.start(q); advanceUntilIdle()
        assertTrue(grid.state.value.canMore)
        grid.more(); grid.more(); advanceUntilIdle()
        assertEquals(listOf(1, 2, 3), grid.ids)
        assertTrue(grid.state.value.isDone)
    }

    @Test fun `pages without anything new are skipped, but not for ever`() = runTest {
        val asked = mutableListOf<Int>()
        val grid = Grid(this) { _, p -> asked += p; ItemsPage(items = if (p == 4) cards(9) else cards(1), pages = 99) }
        grid.start(q); advanceUntilIdle()
        grid.more(); advanceUntilIdle()
        assertEquals(listOf(1, 9), grid.ids)
        assertFalse(grid.state.value.isDone)
        grid.more(); advanceUntilIdle()
        assertTrue(grid.state.value.isDone)
        assertEquals((1..8).toList(), asked)
    }

    @Test fun `a page that failed waits for the retry`() = runTest {
        var broken = true
        val grid = Grid(this) { _, p -> if (p == 2 && broken) throw IOException() else ItemsPage(items = cards(p), pages = 3) }
        grid.start(q); advanceUntilIdle()
        grid.more(); advanceUntilIdle()
        assertNotNull(grid.state.value.error)
        broken = false
        grid.more(); advanceUntilIdle()
        assertEquals(listOf(1), grid.ids)
        grid.retry(); advanceUntilIdle()
        assertEquals(listOf(1, 2), grid.ids)
        assertNull(grid.state.value.error)
    }

    @Test fun `a newer question replaces an older one`() = runTest {
        val asked = mutableListOf<String?>()
        val grid = Grid(this) { m, _ -> asked += m["q"]; delay(if (m["q"] == "on") 1000 else 10); ItemsPage(items = cards(m["q"]!!.length)) }
        grid.start(mapOf("q" to "o"), wait = 350)
        grid.start(mapOf("q" to "on"), wait = 0); delay(100)
        grid.start(q, wait = 350); advanceUntilIdle()
        assertEquals(listOf<String?>("on", "one"), asked)
        assertEquals(listOf(3), grid.ids)
    }

    @Test fun `a failed refresh keeps the cards, a failed new question does not`() = runTest {
        var broken = false
        val grid = Grid(this) { _, _ -> if (broken) throw IOException() else ItemsPage(items = cards(1), pages = 2) }
        grid.start(q); advanceUntilIdle()
        broken = true
        var said = 0
        grid.start(q) { said++ }
        assertTrue(grid.state.value.refreshing)
        advanceUntilIdle()
        assertEquals(1, said)
        assertEquals(listOf(1), grid.ids)
        assertTrue(grid.state.value.canMore)
        grid.start(mapOf("q" to "two"), hold = true)
        assertEquals(listOf(1), grid.ids)
        assertTrue(grid.state.value.stale)
        advanceUntilIdle()
        assertTrue(grid.ids.isEmpty())
        assertNotNull(grid.state.value.error)
        broken = false
        grid.retry(); advanceUntilIdle()
        assertEquals(listOf(1), grid.ids)
    }
}
