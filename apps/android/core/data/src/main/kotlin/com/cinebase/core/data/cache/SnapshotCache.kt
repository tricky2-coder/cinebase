package com.cinebase.core.data.cache

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert

/**
 * Last-known API responses, stored as raw JSON, so a cold start can draw Home and
 * Continue Watching instantly and then refresh from the network (stale-while-revalidate).
 */
@Entity(tableName = "snapshots")
data class Snapshot(
    @PrimaryKey val key: String,
    val json: String,
    val updatedAt: Long,
)

@Dao
interface SnapshotDao {
    @Query("SELECT * FROM snapshots WHERE `key` = :key")
    suspend fun get(key: String): Snapshot?

    @Upsert
    suspend fun put(snapshot: Snapshot)

    @Query("DELETE FROM snapshots")
    suspend fun clear()

    /** Per-profile snapshots, e.g. when a profile is removed or the device signs out. */
    @Query("DELETE FROM snapshots WHERE `key` LIKE :prefix || '%'")
    suspend fun clearPrefix(prefix: String)
}

/**
 * Watch progress not yet confirmed by the server: written every few seconds during playback,
 * removed once POST /api/v1/history succeeds. Rows are per profile, so progress recorded while
 * offline is never sent under a different profile later.
 */
@Entity(tableName = "pending_progress", primaryKeys = ["profileId", "mediaKey"])
data class PendingProgress(
    val profileId: Int,
    val mediaKey: String,
    val json: String,
    val updatedAt: Long,
)

@Dao
interface PendingProgressDao {
    @Query("SELECT * FROM pending_progress WHERE profileId = :profileId ORDER BY updatedAt ASC")
    suspend fun forProfile(profileId: Int): List<PendingProgress>

    @Upsert
    suspend fun put(row: PendingProgress)

    @Query("SELECT * FROM pending_progress WHERE profileId = :profileId AND mediaKey = :mediaKey")
    suspend fun get(profileId: Int, mediaKey: String): PendingProgress?

    /** Only delete the row we sent; a newer position written meanwhile must survive. */
    @Query("DELETE FROM pending_progress WHERE profileId = :profileId AND mediaKey = :mediaKey AND updatedAt = :updatedAt")
    suspend fun deleteIfUnchanged(profileId: Int, mediaKey: String, updatedAt: Long)

    @Query("DELETE FROM pending_progress")
    suspend fun clear()
}

@Database(entities = [Snapshot::class, PendingProgress::class], version = 2, exportSchema = false)
abstract class CacheDatabase : RoomDatabase() {
    abstract fun snapshots(): SnapshotDao
    abstract fun pendingProgress(): PendingProgressDao

    companion object {
        fun create(context: Context): CacheDatabase =
            Room.databaseBuilder(context.applicationContext, CacheDatabase::class.java, "cinebase_cache.db")
                // Only safe while the version never changes: on a version bump this drops BOTH tables,
                // and pending_progress can hold resume points watched offline days ago that never
                // reached the server. Snapshots are just a cache and may be dropped.
                // NOTE: the next schema change must ship a real Migration (.addMigrations) that keeps
                // pending_progress; don't rely on this fallback for it.
                .fallbackToDestructiveMigration()
                .build()
    }
}
