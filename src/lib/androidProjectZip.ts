import JSZip from 'jszip';

export interface AndroidProjectFile {
  path: string;
  language: string;
  summary: string;
  content: string;
}

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  {
    path: 'settings.gradle.kts',
    language: 'kotlin',
    summary: 'Root Gradle settings for Blackbox Dual',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "BlackboxDual"
include(":app")
`,
  },
  {
    path: 'build.gradle.kts',
    language: 'kotlin',
    summary: 'Top-level Gradle plugins (AGP 8.7 + Kotlin 2.0)',
    content: `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21" apply false
}
`,
  },
  {
    path: 'gradle.properties',
    language: 'properties',
    summary: 'AndroidX and Kotlin build flags',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
  },
  {
    path: 'app/build.gradle.kts',
    language: 'kotlin',
    summary: 'App module with CameraX 1.4 ConcurrentCamera, Media3, and Compose',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.blackbox.dual"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.blackbox.dual"
        minSdk = 30
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    val cameraxVersion = "1.4.1"
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-service:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    // CameraX with ConcurrentCamera for simultaneous Front + Rear streams
    implementation("androidx.camera:camera-core:\$cameraxVersion")
    implementation("androidx.camera:camera-camera2:\$cameraxVersion")
    implementation("androidx.camera:camera-lifecycle:\$cameraxVersion")
    implementation("androidx.camera:camera-video:\$cameraxVersion")
    implementation("androidx.camera:camera-view:\$cameraxVersion")
}
`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    language: 'xml',
    summary: 'Strictly offline manifest — NO INTERNET and NO GPS permissions',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Camera + Audio + Foreground Service + WakeLock ONLY -->
    <!-- Explicitly NO android.permission.INTERNET -->
    <!-- Explicitly NO android.permission.ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION -->
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <uses-feature android:name="android.hardware.camera.any" android:required="true" />
    <uses-feature android:name="android.hardware.camera.concurrent" android:required="false" />
    <uses-feature android:name="android.hardware.sensor.accelerometer" android:required="false" />

    <application
        android:allowBackup="false"
        android:label="Blackbox Dual"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:screenOrientation="sensorLandscape">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".DualCameraRecorderService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="camera|microphone" />
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/java/com/blackbox/dual/NoGpsMotionSensor.kt',
    language: 'kotlin',
    summary: 'Zero-GPS linear accelerometer speedometer + G-force impact auto-lock',
    content: `package com.blackbox.dual

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.abs
import kotlin.math.sqrt

data class MotionSnapshot(
    val speedKmh: Float = 0f,
    val gForce: Float = 1f,
    val peakG: Float = 1f
)

/**
 * Purely offline motion & speed estimator using the hardware accelerometer.
 * Zero GPS / zero location / zero network access.
 */
class NoGpsMotionSensor(
    context: Context,
    private val impactThresholdG: Float = 2.2f,
    private val onUpdate: (MotionSnapshot) -> Unit,
    private val onImpactLock: (Float) -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val linearAccel: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)
    private val rawAccel: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private var lastNs = 0L
    private var velocityMs = 0f
    private var peakG = 1f
    private var stationaryCount = 0
    private var lastImpactMs = 0L
    private val grav = FloatArray(3)

    fun start() {
        val sensor = linearAccel ?: rawAccel ?: return
        sensorManager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    }

    fun stop() {
        sensorManager.unregisterListener(this)
    }

    fun calibrateZero() {
        velocityMs = 0f
        peakG = 1f
        stationaryCount = 0
        onUpdate(MotionSnapshot(0f, 1f, 1f))
    }

    override fun onSensorChanged(event: SensorEvent) {
        val nowNs = event.timestamp
        val dt = if (lastNs > 0L) ((nowNs - lastNs) / 1_000_000_000f).coerceIn(0f, 0.1f) else 0.02f
        lastNs = nowNs

        val ax: Float
        val ay: Float
        val az: Float
        if (event.sensor.type == Sensor.TYPE_LINEAR_ACCELERATION) {
            ax = event.values[0]
            ay = event.values[1]
            az = event.values[2]
        } else {
            val alpha = 0.85f
            grav[0] = alpha * grav[0] + (1 - alpha) * event.values[0]
            grav[1] = alpha * grav[1] + (1 - alpha) * event.values[1]
            grav[2] = alpha * grav[2] + (1 - alpha) * event.values[2]
            ax = event.values[0] - grav[0]
            ay = event.values[1] - grav[1]
            az = event.values[2] - grav[2]
        }

        val g = 9.80665f
        val totalG = sqrt((ax / g) * (ax / g) + (ay / g) * (ay / g) + (1f + az / g) * (1f + az / g))
        if (totalG > peakG) peakG = totalG

        val forward = if (abs(ay) < 0.22f) 0f else ay
        if (forward == 0f) {
            stationaryCount++
            velocityMs *= if (stationaryCount > 20) 0.96f else 0.992f
            if (velocityMs < 0.25f) velocityMs = 0f
        } else {
            stationaryCount = 0
            velocityMs = (velocityMs + forward * dt).coerceIn(0f, 62f)
        }

        val nowMs = System.currentTimeMillis()
        if (totalG >= impactThresholdG && nowMs - lastImpactMs > 6000L) {
            lastImpactMs = nowMs
            onImpactLock(totalG)
        }

        onUpdate(MotionSnapshot(speedKmh = velocityMs * 3.6f, gForce = totalG, peakG = peakG))
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
`,
  },
  {
    path: 'app/src/main/java/com/blackbox/dual/LoopStorageManager.kt',
    language: 'kotlin',
    summary: 'Separate FRONT/REAR file writer with automatic loop pruning protecting locked clips',
    content: `package com.blackbox.dual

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
        return File(rootDir, "\${role.uppercase(Locale.US)}_\${stamp}.mp4")
    }

    fun newPhotoFile(role: String, timestampMs: Long = System.currentTimeMillis()): File {
        val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss_SSS", Locale.US).format(Date(timestampMs))
        return File(photoDir, "\${role.uppercase(Locale.US)}_PHOTO_\${stamp}.jpg")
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
`,
  },
  {
    path: 'app/src/main/java/com/blackbox/dual/DualCameraRecorderService.kt',
    language: 'kotlin',
    summary: 'Foreground service binding CameraX ConcurrentCamera for simultaneous front + rear recording',
    content: `package com.blackbox.dual

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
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

        activeRearFile = storage.newSegmentFile("REAR", ts)
        rearVideoCapture?.let { vc ->
            val opts = FileOutputOptions.Builder(activeRearFile!!).build()
            val pending = vc.output.prepareRecording(this, opts)
                .apply { if (withAudio) withAudioEnabled() }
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
                .apply { if (withAudio) withAudioEnabled() }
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
`,
  },
  {
    path: 'app/src/main/java/com/blackbox/dual/MainActivity.kt',
    language: 'kotlin',
    summary: 'Simple dark OLED dashcam cockpit activity (Jetpack Compose)',
    content: `package com.blackbox.dual

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.IBinder
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView

class MainActivity : ComponentActivity() {

    private var recorderService by mutableStateOf<DualCameraRecorderService?>(null)
    private var motionSensor: NoGpsMotionSensor? = null
    private var speedKmh by mutableFloatStateOf(0f)
    private var gForce by mutableFloatStateOf(1f)
    private var statusText by mutableStateOf("Ready · Offline · No GPS")

    private val conn = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            recorderService = (service as DualCameraRecorderService.LocalBinder).getService()
        }
        override fun onServiceDisconnected(name: ComponentName?) {
            recorderService = null
        }
    }

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        bindService(Intent(this, DualCameraRecorderService::class.java), conn, Context.BIND_AUTO_CREATE)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        motionSensor = NoGpsMotionSensor(
            context = this,
            onUpdate = { snap ->
                speedKmh = snap.speedKmh
                gForce = snap.gForce
            },
            onImpactLock = { peak ->
                recorderService?.lockActivePair()
                statusText = "Impact %.1fG — Clip locked".format(peak)
            }
        )
        motionSensor?.start()

        permLauncher.launch(
            arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
        )

        setContent {
            var recording by remember { mutableStateOf(false) }
            val rearView = remember { PreviewView(this) }
            val frontView = remember { PreviewView(this) }

            LaunchedEffect(recorderService) {
                recorderService?.bindDualCameras(
                    rearSurfaceProvider = rearView.surfaceProvider,
                    frontSurfaceProvider = frontView.surfaceProvider
                ) { msg -> statusText = msg }
            }

            Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF07080A)) {
                Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
                    Row(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(Color(0xFF0F1115))) {
                            AndroidView(factory = { rearView }, modifier = Modifier.fillMaxSize())
                            Text("REAR", color = Color.White, fontSize = 12.sp, modifier = Modifier.padding(10.dp))
                        }
                        Box(modifier = Modifier.weight(1f).fillMaxHeight().background(Color(0xFF0F1115))) {
                            AndroidView(factory = { frontView }, modifier = Modifier.fillMaxSize())
                            Text("FRONT", color = Color.White, fontSize = 12.sp, modifier = Modifier.padding(10.dp))
                        }
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text(
                                text = "\${speedKmh.toInt()} KM/H",
                                color = Color(0xFFF59E0B),
                                fontSize = 30.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace
                            )
                            Text(
                                text = "\${"%.2f".format(gForce)} G · \$statusText",
                                color = Color(0xFF9AA1AE),
                                fontSize = 12.sp
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { recorderService?.captureDualFullHdPhoto { statusText = "Saved \$it" } },
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1E222B)),
                                shape = RoundedCornerShape(10.dp)
                            ) { Text("Photo HD", color = Color.White) }

                            Button(
                                onClick = {
                                    recorderService?.lockActivePair()
                                    statusText = "Current clip locked"
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD97706)),
                                shape = RoundedCornerShape(10.dp)
                            ) { Text("Lock", color = Color.Black) }

                            Button(
                                onClick = {
                                    if (recording) recorderService?.stopDualRecording()
                                    else recorderService?.startDualRecording(true)
                                    recording = !recording
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = if (recording) Color(0xFF991B1B) else Color(0xFFEF4444)
                                ),
                                shape = RoundedCornerShape(10.dp)
                            ) { Text(if (recording) "Stop REC" else "Start REC", color = Color.White) }
                        }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        motionSensor?.stop()
        super.onDestroy()
    }
}
`,
  },
  {
    path: '.github/workflows/build-apk.yml',
    language: 'yaml',
    summary: 'Automated GitHub Actions workflow to compile a real .apk with zero local setup',
    content: `name: Build Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: 8.10.2

      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: BlackboxDual-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
`,
  },
  {
    path: 'BUILD_APK.md',
    language: 'markdown',
    summary: 'Step-by-step instructions to compile and install the APK',
    content: `# Building the Blackbox Dual Android APK

This project records **Front and Rear cameras simultaneously** into separate MP4 files using Android **CameraX ConcurrentCamera**, with **NO INTERNET permission** and **NO GPS/Location permission**.

## Option 1: Build APK automatically in the cloud (no Android Studio needed)
1. Unzip this folder and push its contents to a new GitHub repository.
2. Open the **Actions** tab on GitHub and click **Build Android APK → Run workflow**.
3. When it finishes (~2 minutes), download **BlackboxDual-debug-apk** and install \`app-debug.apk\` on your Android phone.

## Option 2: Build locally with Android Studio
1. Open this unzipped folder in **Android Studio Ladybug (2024.2+)**.
2. Wait for Gradle Sync to complete.
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. Copy \`app/build/outputs/apk/debug/app-debug.apk\` to your phone and install.

## Saved File Locations (on phone)
- Video loops: \`Android/data/com.blackbox.dual/files/Movies/BlackboxDual/FRONT_*.mp4\` and \`REAR_*.mp4\`
- Emergency locked clips: \`.../BlackboxDual/LOCKED/\`
- Full HD photos: \`.../BlackboxDual/PHOTOS/FRONT_PHOTO_*.jpg\` and \`REAR_PHOTO_*.jpg\`
`,
  },
];

export async function downloadAndroidProjectZip(): Promise<void> {
  const zip = new JSZip();
  for (const file of ANDROID_PROJECT_FILES) {
    zip.file(file.path, file.content);
  }
  const blob = await zip.generateAsync({type: 'blob'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'BlackboxDual-Android-CameraX-Project.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
