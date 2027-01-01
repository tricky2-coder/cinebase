package com.cinebase.core.data

import java.util.Calendar

/**
 * Matches the website's New Year fireworks rule (`public/js/fireworks.js`):
 * active only from 31 December through 7 January (local device date).
 */
object NewYearDates {
    fun isNewYear(calendar: Calendar = Calendar.getInstance()): Boolean {
        val month = calendar.get(Calendar.MONTH)
        val day = calendar.get(Calendar.DAY_OF_MONTH)
        return (month == Calendar.DECEMBER && day == 31) || (month == Calendar.JANUARY && day <= 7)
    }

    fun displayYear(calendar: Calendar = Calendar.getInstance()): Int {
        val month = calendar.get(Calendar.MONTH)
        val year = calendar.get(Calendar.YEAR)
        return if (month == Calendar.DECEMBER) year + 1 else year
    }
}
