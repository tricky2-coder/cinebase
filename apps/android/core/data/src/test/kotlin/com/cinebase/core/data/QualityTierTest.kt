package com.cinebase.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QualityTierTest {

    @Test
    fun `the menu lists 4K, 1080p and 720p, and 1080p is the default`() {
        assertEquals(listOf("4K", "1080p", "720p"), QualityTier.entries.map { it.label })
        assertEquals(QualityTier.FHD, QualityTier.DEFAULT)
    }

    @Test
    fun `videos are sorted by their frame, so wide films keep their class`() {
        assertEquals(QualityTier.FHD, QualityTier.of(1920, 1080))
        assertEquals(QualityTier.FHD, QualityTier.of(1920, 872)) // the "872p" scope film
        assertEquals(QualityTier.FHD, QualityTier.of(1998, 1080))
        assertEquals(QualityTier.UHD, QualityTier.of(3840, 1600))
        assertEquals(QualityTier.UHD, QualityTier.of(3840, 2160))
        assertEquals(QualityTier.UHD, QualityTier.of(2560, 1440))
        assertEquals(QualityTier.HD, QualityTier.of(1280, 720))
        assertEquals(QualityTier.HD, QualityTier.of(1280, 536))
        assertEquals(QualityTier.HD, QualityTier.of(854, 480)) // smaller still counts as the 720p class
        assertEquals(QualityTier.FHD, QualityTier.of(0, 1080)) // width unknown
        assertNull(QualityTier.of(0, 0))
    }

    @Test
    fun `each tier is a ceiling`() {
        assertTrue(QualityTier.FHD.fits(1920, 1080))
        assertTrue(QualityTier.FHD.fits(1280, 720))
        assertFalse(QualityTier.FHD.fits(3840, 2160))
        assertFalse(QualityTier.HD.fits(1920, 800))
        assertTrue(QualityTier.UHD.fits(7680, 4320))
    }

    @Test
    fun `server labels map to tiers`() {
        assertEquals(QualityTier.UHD, QualityTier.ofLines(2160))
        assertEquals(QualityTier.UHD, QualityTier.ofLines(1440))
        assertEquals(QualityTier.FHD, QualityTier.ofLines(1080))
        assertEquals(QualityTier.HD, QualityTier.ofLines(720))
        assertEquals(QualityTier.HD, QualityTier.ofLines(480))
        assertNull(QualityTier.ofLines(0))
    }

    @Test
    fun `stored values survive renames and junk falls back to 1080p`() {
        assertEquals(QualityTier.UHD, QualityTier.fromStored("UHD"))
        assertEquals(QualityTier.HD, QualityTier.fromStored("720p"))
        assertEquals(QualityTier.FHD, QualityTier.fromStored(null))
        assertEquals(QualityTier.FHD, QualityTier.fromStored("auto"))
    }
}
