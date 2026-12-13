package com.cinebase.tv.launcher

import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DeepLinksTest {
    @Test
    fun `title links round-trip`() {
        val ref = TitleRef(TitleSource.TV, "1396")
        assertEquals("cinebase://title/tv/1396", DeepLinks.title(ref))
        assertEquals(ref, DeepLinks.parse(DeepLinks.title(ref)))
        assertEquals(TitleRef(TitleSource.ANIME, "21"), DeepLinks.parse("cinebase://title/anime/21/"))
    }

    @Test
    fun `foreign or malformed links are ignored`() {
        assertNull(DeepLinks.parse("https://title/tv/1396"))
        assertNull(DeepLinks.parse("cinebase://other/tv/1396"))
        assertNull(DeepLinks.parse("cinebase://title/podcast/1"))
        assertNull(DeepLinks.parse("cinebase://title/tv/abc"))
        assertNull(DeepLinks.parse("cinebase://title/tv"))
        assertNull(DeepLinks.parse("cinebase://title/tv/1/extra"))
        assertNull(DeepLinks.parse(null))
    }
}
