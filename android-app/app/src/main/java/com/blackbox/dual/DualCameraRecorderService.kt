package com.blackbox.dual

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Binder
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.camera.core.CameraSelector
import androidx.camera.core.ConcurrentCamera
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import java.io.File

/**
 * Dual-camera foreground recording service using CameraX ConcurrentCamera.
 * Writes Front and Rear feeds to completely separate MP4 files simultaneously,
 * auto-rotates segments for seamless loop recording, and captures Full HD stills.
 */
class DualCameraRecorderService : LifecycleService() {

    inner class LocalBinder : Binder() {
        fun getService(): DualCameraRecorderService = this@DualCameraRecorderService
    }

    private val binder = LocalBinder()
    private val mainHandler = Handler(Looper.getMainLooper())
    private lateinit var storage: LoopStorageManager
    private var wakeLock: PowerManager.WakeLock? = null

    private var frontVideoCapture: VideoCapture<Recorder>? = null
    private var rearVideoCapture: VideoCapture<Recorder>? = null
    private var frontImageCapture: ImageCapture? = null
    private var rearImageCapture: ImageCapture? = null

    private var frontRecording: Recording? = null
    private var rearRecording: Recording? = null
    private var activeFrontFile: File? = null
    private var activeRearFile: File? = null

    private var isRecording = false
    private var lockCurrentPair = false
    var loopDurationMs: Long = 3L * 60_000L

    private val loopCutRunnable = object : Runnable {
        override fun run() {
            if (isRecording) {
                rotateSegments()
                mainHandler.postDelayed(this, loopDurationMs)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        storage = LoopStorageManager(this)
        createNotificationChannel()
    }

    override fun onBind(intent: Intent): IBinder {
        super.onBind(intent)
        return binder
    }

    fun bindDualCameras(
        rearSurfaceProvider: Preview.SurfaceProvider?,
        frontSurfaceProvider: Preview.SurfaceProvider?,
        onStatus: (String) -> Unit
    ) {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = future.get()
            provider.unbindAll()

            val rearSelector = CameraSelector.DEFAULT_BACK_CAMERA
            val frontSelector = CameraSelector.DEFAULT_FRONT_CAMERA

            val rearPreview = Preview.Builder().build().apply {
                rearSurfaceProvider?.let { setSurfaceProvider(it) }
            }
            val frontPreview = Preview.Builder().build().apply {
                frontSurfaceProvider?.let { setSurfaceProvider(it) }
            }

            val rearRecorder = Recorder.Builder()
                .setQualitySelector(QualitySelector.from(Quality.FHD))
                .build()
            val frontRecorder = Recorder.Builder()
                .setQualitySelector(QualitySelector.from(Quality.FHD))
                .build()

            rearVideoCapture = VideoCapture.withOutput(rearRecorder)
            frontVideoCapture = VideoCapture.withOutput(frontRecorder)

            rearImageCapture = ImageCapture.Builder()
                .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                .build()
            frontImageCapture = ImageCapture.Builder()
                .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                .build()

            if (provider.availableConcurrentCameraInfos.isNotEmpty()) {
                val rearConfig = ConcurrentCamera.SingleCameraConfig(
                    rearSelector,
                    UseCaseGroup.Builder()
                        .addUseCase(rearPreview)
                        .addUseCase(rearVideoCapture!!)
                        .addUseCase(rearImageCapture!!)
                        .build(),
                    this
                )
                val frontConfig = ConcurrentCamera.SingleCameraConfig(
                    frontSelector,
                    UseCaseGroup.Builder()
                        .addUseCase(frontPreview)
                        .addUseCase(frontVideoCapture!!)
                        .addUseCase(frontImageCapture!!)
                        .build(),
                    this
                )
                provider.bindToLifecycle(listOf(rearConfig, frontConfig))
                onStatus("Dual ConcurrentCamera ready (Front + Rear simultaneous)")
            } else {
                // Hardware fallback if chipset does not advertise ConcurrentCamera
                provider.bindToLifecycle(this, rearSelector, rearPreview, rearVideoCapture!!, rearImageCapture!!)
                onStatus("Device lacks hardware ConcurrentCamera — Rear camera active")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    fun startDualRecording(withAudio: Boolean = true) {
        if (isRecording) return
        isRecording = true
        acquireWakeLock()
        startForeground(101, buildNotification("Recording Front + Rear offline"))
        startPairFiles(withAudio)
        mainHandler.postDelayed(loopCutRunnable, loopDurationMs)
    }

    fun stopDualRecording() {
        isRecording = false
        mainHandler.removeCallbacks(loopCutRunnable)
        frontRecording?.stop()
        rearRecording?.stop()
        frontRecording = null
        rearRecording = null
        releaseWakeLock()
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    fun lockActivePair() {
        lockCurrentPair = true
    }

    fun captureDualFullHdPhoto(onSaved: (String) -> Unit) {
        val ts = System.currentTimeMillis()
        val executor = ContextCompat.getMainExecutor(this)
        rearImageCapture?.let { cap ->
            val out = storage.newPhotoFile("REAR", ts)
            cap.takePicture(
                ImageCapture.OutputFileOptions.Builder(out).build(),
                executor,
                object : ImageCapture.OnImageSavedCallback {
                    override fun onImageSaved(res: ImageCapture.OutputFileResults) = onSaved(out.name)
                    override fun onError(e: ImageCaptureException) = Unit
                }
            )
        }
        frontImageCapture?.let { cap ->
            val out = storage.newPhotoFile("FRONT", ts)
            cap.takePicture(
                ImageCapture.OutputFileOptions.Builder(out).build(),
                executor,
                object : ImageCapture.OnImageSavedCallback {
                    override fun onImageSaved(res: ImageCapture.OutputFileResults) = onSaved(out.name)
                    override fun onError(e: ImageCaptureException) = Unit
                }
            )
        }
    }

    private fun rotateSegments() {
        frontRecording?.stop()
        rearRecording?.stop()
        startPairFiles(withAudio = true)
    }

    private fun startPairFiles(withAudio: Boolean) {
        storage.enforceLoopQuota()
        val ts = System.currentTimeMillis()
        val executor = ContextCompat.getMainExecutor(this)

        val hasAudioPerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        val enableAudio = withAudio && hasAudioPerm

        activeRearFile = storage.newSegmentFile("REAR", ts)
        rearVideoCapture?.let { vc ->
            val opts = FileOutputOptions.Builder(activeRearFile!!).build()
            val pending = vc.output.prepareRecording(this, opts)
                .apply { if (enableAudio) withAudioEnabled() }
            val currentFile = activeRearFile!!
            rearRecording = pending.start(executor) { event ->
                if (event is VideoRecordEvent.Finalize && lockCurrentPair) {
                    storage.lockFile(currentFile)
                }
            }
        }

        activeFrontFile = storage.newSegmentFile("FRONT", ts)
        frontVideoCapture?.let { vc ->
            val opts = FileOutputOptions.Builder(activeFrontFile!!).build()
            val pending = vc.output.prepareRecording(this, opts)
                .apply { if (enableAudio) withAudioEnabled() }
            val currentFile = activeFrontFile!!
            frontRecording = pending.start(executor) { event ->
                if (event is VideoRecordEvent.Finalize && lockCurrentPair) {
                    storage.lockFile(currentFile)
                    lockCurrentPair = false
                }
            }
        }
    }

    private fun acquireWakeLock() {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BlackboxDual::RecLock").apply {
            acquire(6L * 60 * 60 * 1000L)
        }
    }

    private fun releaseWakeLock() {
        wakeLock?.takeIf { it.isHeld }?.release()
        wakeLock = null
    }

    private fun createNotificationChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        val ch = NotificationChannel("dashcam", "Dashcam Recording", NotificationManager.IMPORTANCE_LOW)
        nm.createNotificationChannel(ch)
    }

    private fun buildNotification(text: String): Notification {
        return Notification.Builder(this, "dashcam")
            .setContentTitle("Blackbox Dual — Offline")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .setOngoing(true)
            .build()
    }
}
