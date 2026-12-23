package com.cinebase.feature.person

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CleanBioTest {
    @Test
    fun `anilist markup is reduced to readable text`() {
        val raw = "__Height:__ 170 cm\n\nKnown for <i>Naruto</i>. ~!Secret ending!~ See [her blog](https://x.example).\n\n\n\nEnd"
        assertEquals("Height: 170 cm\n\nKnown for Naruto.  See her blog.\n\nEnd", cleanBio(raw))
    }

    @Test
    fun `blank bios become null`() {
        assertNull(cleanBio(null))
        assertNull(cleanBio("   "))
        assertNull(cleanBio("~!only a spoiler!~"))
    }
}
