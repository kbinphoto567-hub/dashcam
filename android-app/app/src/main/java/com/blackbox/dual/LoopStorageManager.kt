package com.blackbox.dual

import android.content.Context
import android.os.Environment
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Saves FRONT and REAR videos & Full HD photos into separate local files:
 *   Movies/BlackboxDual/FRONT_2026-12-28_08-12-00.mp4
 *   Movies/BlackboxDual/REAR_2026-12-28_08-12-00.mp4
 *   Movies/BlackboxDual/LOCKED/FRONT_...mp4
 */
class LoopStorageManager(private val context: Context, private val maxStorageBytes: Long = 8L * 1024 * 1024 * 1024) {

    val rootDir: File by lazy {
        val base = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: context.filesDir
        File(base, "BlackboxDual").apply { mkdirs() }
    }

    val lockedDir: File by lazy {
        File(rootDir, "LOCKED").apply { mkdirs() }
    }

    val photoDir: File by lazy {
        File(rootDir, "PHOTOS").apply { mkdirs() }
    }

    fun newSegmentFile(role: String, timestampMs: Long = System.currentTimeMillis()): File {
        val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date(timestampMs))
        return File(rootDir, "${role.uppercase(Locale.US)}_${stamp}.mp4")
    }

    fun newPhotoFile(role: String, timestampMs: Long = System.currentTimeMillis()): File {
        val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss_SSS", Locale.US).format(Date(timestampMs))
        return File(photoDir, "${role.uppercase(Locale.US)}_PHOTO_${stamp}.jpg")
    }

    fun lockFile(file: File): File {
        if (!file.exists()) return file
        val dest = File(lockedDir, file.name)
        return if (file.renameTo(dest)) dest else file
    }

    /** Deletes oldest UNLOCKED video files whenever total disk usage exceeds maxStorageBytes. */
    fun enforceLoopQuota() {
        val unlocked = rootDir.listFiles()
            ?.filter { it.isFile && it.extension.equals("mp4", ignoreCase = true) }
            ?.sortedBy { it.lastModified() }
            ?.toMutableList() ?: return

        var totalBytes = directorySize(rootDir)
        while (totalBytes > maxStorageBytes && unlocked.isNotEmpty()) {
            val oldest = unlocked.removeAt(0)
            val size = oldest.length()
            if (oldest.delete()) {
                totalBytes -= size
            }
        }
    }

    fun directorySize(dir: File): Long {
        var total = 0L
        dir.walkTopDown().forEach { f -> if (f.isFile) total += f.length() }
        return total
    }
}
