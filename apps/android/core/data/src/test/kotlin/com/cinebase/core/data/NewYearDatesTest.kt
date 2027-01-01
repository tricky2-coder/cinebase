package com.cinebase.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class NewYearDatesTest {
    private fun date(year: Int, month: Int, day: Int): Calendar = Calendar.getInstance().apply {
        clear()
        set(year, month, day, 12, 0, 0)
    }

    @Test
    fun activeFromDec31ThroughJan7() {
        assertFalse(NewYearDates.isNewYear(date(2026, Calendar.DECEMBER, 30)))
        assertTrue(NewYearDates.isNewYear(date(2026, Calendar.DECEMBER, 31)))
        for (day in 1..7) {
            assertTrue("Jan $day should be active", NewYearDates.isNewYear(date(2027, Calendar.JANUARY, day)))
        }
        assertFalse(NewYearDates.isNewYear(date(2027, Calendar.JANUARY, 8)))
    }

    @Test
    fun displayYearRollsOverOnDec31() {
        assertEquals(2027, NewYearDates.displayYear(date(2026, Calendar.DECEMBER, 31)))
        assertEquals(2027, NewYearDates.displayYear(date(2027, Calendar.JANUARY, 1)))
        assertEquals(2027, NewYearDates.displayYear(date(2027, Calendar.JANUARY, 7)))
    }
}
