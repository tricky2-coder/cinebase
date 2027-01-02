package com.cinebase.feature.search

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.MIN_LETTERS
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.FoundPerson
import com.cinebase.core.model.SearchResponse
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SearchUiState(
    val query: String = "",
    /** The words the results on screen are for: "" = what is trending, null = nothing has come yet. */
    val answered: String? = null,
    val results: List<CatalogItem> = emptyList(),
    val people: List<FoundPerson> = emptyList(),
    /** The results are for this spelling, because nothing matched what was typed. */
    val corrected: String? = null,
    val didYouMean: String? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val page: Int = 1,
    val pages: Int = 1,
) {
    /** What is asked for: nothing until there are two letters. */
    val words: String get() = wordsOf(query)
    val isEmpty: Boolean get() = results.isEmpty() && people.isEmpty()
}

private fun wordsOf(text: String) = text.trim().takeIf { it.length >= MIN_LETTERS }.orEmpty()

class SearchViewModel(private val find: suspend (words: String, page: Int) -> SearchResponse) : ViewModel() {
    private val _state = MutableStateFlow(SearchUiState())
    val state: StateFlow<SearchUiState> = _state.asStateFlow()
    private var job: Job? = null
    private var more: Job? = null

    init { run(0) }

    fun type(c: Char) = setQuery(_state.value.query + c)
    fun delete() = setQuery(_state.value.query.dropLast(1))
    fun clear() = setQuery("")

    /** [now] = a whole search at once (voice, a recent one): no waiting for the next letter. */
    fun setQuery(text: String, now: Boolean = false) {
        // No space at the start and never two in a row: they are easy to press and never meant
        val q = text.replace(Regex("\\s+"), " ").trimStart().take(MAX_LETTERS)
        val before = _state.value
        _state.value = before.copy(query = q)
        if (wordsOf(q) != before.words || (now && before.answered != wordsOf(q))) run(if (now) 0 else PAUSE)
    }

    fun retry() = run(0)

    private fun run(wait: Long) {
        job?.cancel()
        more?.cancel()
        val words = _state.value.words
        if (words == _state.value.answered) { // back to what is on screen
            _state.update { it.copy(loading = false, error = null) }
            return
        }
        _state.update { it.copy(loading = true, error = null) }
        job = viewModelScope.launch {
            // Remote typing is slow: ask once the letters pause
            if (wait > 0 && words.isNotEmpty()) delay(wait)
            try {
                val r = find(words, 1)
                _state.update {
                    it.copy(
                        answered = words, results = r.all, people = r.people.filter { p -> p.ref != null },
                        corrected = r.corrected?.to, didYouMean = r.didYouMean,
                        loading = false, page = r.page ?: 1, pages = r.pages ?: 1,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Old results would look like the answer
                _state.update { it.copy(answered = null, results = emptyList(), people = emptyList(), corrected = null, didYouMean = null, loading = false, error = e) }
            }
        }
    }

    /** The next page, when the last rows come near. */
    fun loadMore() {
        val s = _state.value
        val answered = s.answered ?: return
        if (s.loading || s.page >= s.pages || more?.isActive == true) return
        more = viewModelScope.launch {
            try {
                val r = find(s.corrected ?: answered, s.page + 1)
                _state.update {
                    if (it.answered != answered) it
                    else it.copy(results = (it.results + r.all).distinctBy { c -> c.key }, page = s.page + 1, pages = r.pages ?: s.pages)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // The next scroll tries again
            }
        }
    }

    private companion object { const val PAUSE = 350L; const val MAX_LETTERS = 100 }
}
