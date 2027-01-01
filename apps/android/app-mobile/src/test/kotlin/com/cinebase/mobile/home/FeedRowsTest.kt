package com.cinebase.mobile.home

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.FeedRow
import com.cinebase.core.model.RowOption
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedRowsTest {
    private fun card(id: Int) = CatalogItem(id = "$id", mediaType = "movie", href = "/m/$id")
    private fun row(key: String, vararg ids: Int) = FeedRow(key, items = ids.map(::card))
    private fun open(key: String) = FeedRow(key)

    @Test fun `asks for the missing row and the next four`() {
        val rows = listOf(row("a", 1)) + (1..9).map { open("r$it") }
        assertEquals(listOf("r1", "r2", "r3", "r4", "r5"), nextKeys(rows, 0, emptySet()))
        assertEquals(listOf("r6", "r7", "r8", "r9"), nextKeys(rows, 3, setOf("r1", "r2", "r3", "r4", "r5")))
    }

    @Test fun `does not ask when missing rows are far away or already asked for`() {
        val rows = (1..5).map { row("a$it", it) } + open("late")
        assertTrue(nextKeys(rows, 0, emptySet()).isEmpty())
        assertEquals(listOf("late"), nextKeys(rows, 2, emptySet()))
        assertTrue(nextKeys(rows, 2, setOf("late")).isEmpty())
        assertTrue(nextKeys(rows, -1, emptySet()).isEmpty())
    }

    @Test fun `a refresh keeps loaded rows but retries failed ones`() {
        val old = listOf(row("a", 1), row("b", 2), row("c"))
        val merged = mergeRows(old, listOf(row("a", 9), open("b"), open("c"), open("d")), failed = setOf("c"), picked = emptyMap())
        assertEquals("9", merged[0].items!![0].id)
        assertEquals("2", merged[1].items!![0].id)
        assertNull(merged[2].items)
        assertNull(merged[3].items)
    }

    @Test fun `a refresh keeps what was picked while the option exists`() {
        val options = listOf(RowOption("Netflix", "n", on = true), RowOption("Hulu", "h"))
        val old = listOf(row("prov", 5).copy(options = options))
        val fresh = listOf(row("prov", 1).copy(options = options))
        assertEquals("5", mergeRows(old, fresh, emptySet(), mapOf("prov" to "h"))[0].items!![0].id)
        assertEquals("1", mergeRows(old, fresh, emptySet(), mapOf("prov" to "gone"))[0].items!![0].id)
        assertEquals("Hulu", fresh[0].chosen(mapOf("prov" to "h"))?.label)
        assertEquals("Netflix", fresh[0].chosen(emptyMap())?.label)
        assertNull(row("x", 1).chosen(emptyMap()))
    }

    @Test fun `empty rows are not drawn, waiting ones are`() {
        assertEquals(listOf("a", "w"), listOf(row("a", 1), row("empty"), open("w")).drawable().map { it.key })
    }

    @Test fun `my list follows the saved titles`() {
        val shown = listOf(card(1), card(2))
        val ids = setOf("movie:1", "movie:2")
        assertFalse(myListIsOld(shown, emptySet(), ids))
        assertTrue(myListIsOld(shown, ids, ids + "movie:3"))
        val left = withoutRemoved(shown, ids, setOf("movie:2"))
        assertEquals(listOf("2"), left.map { it.id })
        assertFalse(myListIsOld(left, ids, setOf("movie:2")))
        val full = (1..20).map(::card)
        val all = (1..30).map { "movie:$it" }.toSet()
        assertFalse(myListIsOld(full, emptySet(), all))
        assertTrue(myListIsOld(full, all, all + "movie:99"))
    }

    @Test fun `the slideshow leaves room for the first row`() {
        assertEquals(411f * 1.72f, heroHeight(411f, 914f, 104f), .5f)
        assertEquals(640f - 104 - 62, heroHeight(360f, 640f, 104f), .5f)
        assertTrue(heroHeight(914f, 411f, 104f) <= 411 - 104 - 62)
        assertEquals(220f, heroHeight(600f, 250f, 104f), .1f)
    }
}
