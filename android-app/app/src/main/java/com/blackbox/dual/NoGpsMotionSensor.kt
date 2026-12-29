package com.blackbox.dual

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
