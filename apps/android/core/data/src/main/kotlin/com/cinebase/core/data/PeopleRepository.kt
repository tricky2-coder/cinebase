package com.cinebase.core.data

import com.cinebase.core.model.FollowState
import com.cinebase.core.model.NotificationsResponse
import com.cinebase.core.model.PersonDetail
import com.cinebase.core.model.PersonRef
import com.cinebase.core.network.CineApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Person pages, follows and new-release notifications for the active profile (plan.md V1.1). */
class PeopleRepository(private val api: CineApi) {

    /** Shown on the nav rail; seeded from /me/bootstrap, updated whenever notifications load. */
    private val _unread = MutableStateFlow(0)
    val unreadCount: StateFlow<Int> = _unread.asStateFlow()

    fun seedUnread(count: Int) { _unread.value = count }
    fun reset() { _unread.value = 0 }

    suspend fun person(ref: PersonRef): PersonDetail = api.person(ref)

    suspend fun followState(ref: PersonRef): FollowState = api.followState(ref)

    suspend fun setFollowing(ref: PersonRef, follow: Boolean): FollowState =
        if (follow) api.follow(ref) else api.unfollow(ref)

    suspend fun setNotify(ref: PersonRef, enabled: Boolean): FollowState = api.setNotify(ref, enabled)

    /** [sync] asks the server to check followed people for new releases first. */
    suspend fun notifications(sync: Boolean): NotificationsResponse =
        api.notifications(sync).also { _unread.value = it.unreadCount }

    suspend fun markRead(id: Int) {
        _unread.value = api.markNotificationsRead(id = id).unreadCount
    }

    suspend fun markAllRead() {
        _unread.value = api.markNotificationsRead(all = true).unreadCount
    }
}
