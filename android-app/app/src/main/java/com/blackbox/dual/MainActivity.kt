package com.blackbox.dual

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
                                text = "${speedKmh.toInt()} KM/H",
                                color = Color(0xFFF59E0B),
                                fontSize = 30.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace
                            )
                            Text(
                                text = "${"%.2f".format(gForce)} G · $statusText",
                                color = Color(0xFF9AA1AE),
                                fontSize = 12.sp
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { recorderService?.captureDualFullHdPhoto { statusText = "Saved $it" } },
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
