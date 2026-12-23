package com.cinebase.mobile.title

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.LenientInt
import com.cinebase.core.model.LenientString
import com.cinebase.core.model.PersonRef
import com.cinebase.core.network.CineApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** GET /person/{source}/{id} */
@Serializable
data class PersonPage(
    val person: Info = Info(),
    val knownFor: List<CatalogItem> = emptyList(),
    val collaborators: List<Colleague> = emptyList(),
    val films: List<CatalogItem> = emptyList(),
    val tvShows: List<CatalogItem> = emptyList(),
) {
    @Serializable
    data class Info(
        val name: String = "",
        @Serializable(LenientString::class) val department: String? = null,
        @Serializable(LenientString::class) val birthday: String? = null,
        @Serializable(LenientString::class) val deathday: String? = null,
        @Serializable(LenientInt::class) val age: Int? = null,
        @Serializable(LenientString::class) val birthplace: String? = null,
        @Serializable(LenientString::class) val biography: String? = null,
        @SerialName("biography_html") @Serializable(LenientString::class) val biographyHtml: String? = null,
        @Serializable(LenientString::class) val photo: String? = null,
    ) {
        val story: String get() = plainText(biographyHtml?.ifBlank { null } ?: biography.orEmpty())
        /** "Born June 17, 1961 (65)", "Died …", the place. */
        val lines: List<String> get() = listOfNotNull(
            day(birthday)?.let { "Born $it" + if (age != null && deathday.isNullOrBlank()) " ($age)" else "" },
            day(deathday)?.let { "Died $it" + if (age != null) " (aged $age)" else "" },
            birthplace?.ifBlank { null },
        )
    }

    @Serializable
    data class Colleague(
        @Serializable(LenientString::class) val id: String? = null,
        @Serializable(LenientString::class) val href: String? = null,
        val name: String = "",
        @Serializable(LenientString::class) val photo: String? = null,
        @Serializable(LenientString::class) val role: String? = null,
    )
}

suspend fun CineApi.personPage(ref: PersonRef): PersonPage = client.get("person/${ref.source.path}/${ref.id}")

/** What somebody did in a title, or its year. */
fun credit(c: CatalogItem): String = (c.role?.ifBlank { null } ?: c.releaseYear.orEmpty()).let { if (c.upcoming) (if (it.isBlank()) "Upcoming" else "Upcoming • $it") else it }

private val SPACES = Regex("[ \\t\\x0B\\f\\r\\n]+")
private val BREAK = Regex("(?i)<br\\s*/?>")
private val BLOCK = Regex("(?i)</?(p|div|ul|ol|h[1-6])(\\s[^>]*)?>")
private val ITEM = Regex("(?i)<li(\\s[^>]*)?>")
private val TAG = Regex("</?[a-zA-Z][^>]*>")
private val ENTITY = Regex("&(#x[0-9a-fA-F]+|#\\d+|[a-zA-Z]+);")
private val NAMES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ", "hellip" to "…", "ndash" to "–", "mdash" to "—", "rsquo" to "’", "lsquo" to "‘", "ldquo" to "“", "rdquo" to "”")

/** Simple HTML as text with line breaks. Plain text keeps its own. */
fun plainText(html: String): String {
    val marked = if (TAG.containsMatchIn(html)) html.replace(SPACES, " ").replace(BREAK, "\n").replace(BLOCK, "\n\n").replace(ITEM, "\n• ").replace(TAG, "") else html
    // Entities last and once: "&amp;lt;" is the text "&lt;"
    return ENTITY.replace(marked) { m ->
        val e = m.groupValues[1]
        val code = when { e.startsWith("#x", true) -> e.drop(2).toIntOrNull(16); e.startsWith("#") -> e.drop(1).toIntOrNull(); else -> null }
        if (code != null && Character.isValidCodePoint(code)) String(Character.toChars(code)) else NAMES[e] ?: m.value
    }.lines().joinToString("\n") { it.trim() }.replace(Regex("\n{3,}"), "\n\n").trim()
}
