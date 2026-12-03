package com.indiery1235.bloomchatmobile

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class CallAudioModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var callAudioActive = false
  private var originalMode = AudioManager.MODE_NORMAL
  private var originalSpeakerphone = false
  private var originalCommunicationDevice: AudioDeviceInfo? = null
  private var requestedRoute: String? = null

  override fun getName(): String = "CallAudioModule"

  @ReactMethod
  fun startCallAudio(defaultSpeaker: Boolean, promise: Promise) {
    try {
      if (!callAudioActive) {
        originalMode = audioManager.mode
        originalSpeakerphone = audioManager.isSpeakerphoneOn
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          originalCommunicationDevice = audioManager.communicationDevice
        }
      }
      callAudioActive = true
      audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

      // Keep a connected Bluetooth call device as the active route when a call starts.
      val bluetooth = findBluetoothCallDevice()
      if (bluetooth != null && routeToBluetooth(bluetooth)) {
        requestedRoute = "bluetooth"
      } else {
        requestedRoute = if (defaultSpeaker) "speaker" else "earpiece"
        applyRoute(requestedRoute!!)
      }
      promise.resolve(audioState(true))
    } catch (error: Exception) {
      promise.reject("CALL_AUDIO_START_FAILED", error)
    }
  }

  @ReactMethod
  fun setAudioRoute(route: String, promise: Promise) {
    try {
      if (route !in listOf("bluetooth", "speaker", "earpiece")) {
        promise.reject("INVALID_AUDIO_ROUTE", "Unknown audio route: $route")
        return
      }
      audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
      val switched = applyRoute(route)
      if (switched) requestedRoute = route
      promise.resolve(audioState(switched))
    } catch (error: Exception) {
      promise.reject("CALL_AUDIO_ROUTE_FAILED", error)
    }
  }

  @ReactMethod
  fun getAudioState(promise: Promise) {
    try {
      promise.resolve(audioState(true))
    } catch (error: Exception) {
      promise.reject("CALL_AUDIO_STATE_FAILED", error)
    }
  }

  @ReactMethod
  fun stopCallAudio(promise: Promise) {
    try {
      if (callAudioActive) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          audioManager.clearCommunicationDevice()
          originalCommunicationDevice?.let { audioManager.setCommunicationDevice(it) }
        } else {
          @Suppress("DEPRECATION")
          audioManager.isBluetoothScoOn = false
          @Suppress("DEPRECATION")
          audioManager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          audioManager.isSpeakerphoneOn = originalSpeakerphone
        }
        audioManager.mode = originalMode
      }
      callAudioActive = false
      requestedRoute = null
      originalCommunicationDevice = null
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("CALL_AUDIO_STOP_FAILED", error)
    }
  }

  private fun applyRoute(route: String): Boolean {
    if (route == "bluetooth") {
      val device = findBluetoothCallDevice() ?: return false
      return routeToBluetooth(device)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val type = if (route == "speaker") AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
      val device = audioManager.availableCommunicationDevices.firstOrNull { it.type == type }
      if (device != null) return audioManager.setCommunicationDevice(device)
      audioManager.clearCommunicationDevice()
      return route == "earpiece"
    }

    @Suppress("DEPRECATION")
    audioManager.isBluetoothScoOn = false
    @Suppress("DEPRECATION")
    audioManager.stopBluetoothSco()
    @Suppress("DEPRECATION")
    audioManager.isSpeakerphoneOn = route == "speaker"
    return true
  }

  private fun routeToBluetooth(device: AudioDeviceInfo): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return audioManager.setCommunicationDevice(device)
    }
    @Suppress("DEPRECATION")
    audioManager.isSpeakerphoneOn = false
    @Suppress("DEPRECATION")
    audioManager.startBluetoothSco()
    @Suppress("DEPRECATION")
    audioManager.isBluetoothScoOn = true
    return true
  }

  private fun findBluetoothCallDevice(): AudioDeviceInfo? {
    val outputs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    } else emptyList()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return audioManager.availableCommunicationDevices.firstOrNull { isBluetoothType(it.type) }
    }
    return outputs.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
  }

  private fun isBluetoothType(type: Int): Boolean =
    type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && type == AudioDeviceInfo.TYPE_BLE_HEADSET)

  private fun audioState(switched: Boolean) = Arguments.createMap().apply {
    val device = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audioManager.communicationDevice else null
    @Suppress("DEPRECATION")
    val scoOn = audioManager.isBluetoothScoOn
    @Suppress("DEPRECATION")
    val speakerOn = audioManager.isSpeakerphoneOn
    val bluetoothDevice = device?.takeIf { isBluetoothType(it.type) } ?: findBluetoothCallDevice()
    val route = when {
      device != null && isBluetoothType(device.type) -> "bluetooth"
      scoOn || requestedRoute == "bluetooth" && bluetoothDevice != null -> "bluetooth"
      device?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER || speakerOn -> "speaker"
      requestedRoute == "speaker" -> "speaker"
      else -> "earpiece"
    }
    putString("route", route)
    putBoolean("bluetoothAvailable", bluetoothDevice != null)
    putString("bluetoothName", bluetoothDevice?.productName?.toString())
    putBoolean("switched", switched)
  }
}
