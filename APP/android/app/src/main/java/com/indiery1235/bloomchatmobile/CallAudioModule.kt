package com.indiery1235.bloomchatmobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap

class CallAudioModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var audioFocusRequest: AudioFocusRequest? = null

  override fun getName(): String = "CallAudioModule"

  private fun audioManager(): AudioManager? =
    reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private fun isBluetoothType(type: Int): Boolean {
    if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP) {
      return true
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && type == AudioDeviceInfo.TYPE_HEARING_AID) {
      return true
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
      (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER)
    ) {
      return true
    }
    return false
  }

  private fun findBluetoothCommDevice(manager: AudioManager): AudioDeviceInfo? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val comm = manager.availableCommunicationDevices
      val preferredSco = comm.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
      if (preferredSco != null) return preferredSco
      val preferredBle = comm.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET || it.type == AudioDeviceInfo.TYPE_HEARING_AID
      }
      if (preferredBle != null) return preferredBle
      val anyBtComm = comm.firstOrNull { isBluetoothType(it.type) }
      if (anyBtComm != null) return anyBtComm
    }
    return null
  }

  private fun findAnyConnectedBluetoothOutput(manager: AudioManager): AudioDeviceInfo? {
    findBluetoothCommDevice(manager)?.let { return it }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val outputs = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      return outputs.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
        ?: outputs.firstOrNull { isBluetoothType(it.type) }
    }
    return null
  }

  private fun activeRoute(manager: AudioManager): String {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val comm = manager.communicationDevice
      if (comm != null) {
        if (isBluetoothType(comm.type)) return "bluetooth"
        if (comm.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return "speaker"
        return "earpiece"
      }
    }
    @Suppress("DEPRECATION")
    if (manager.isBluetoothScoOn) return "bluetooth"
    @Suppress("DEPRECATION")
    if (manager.isSpeakerphoneOn) return "speaker"
    return "earpiece"
  }

  private fun buildAudioState(manager: AudioManager, switched: Boolean = true): WritableMap {
    val btDevice = findAnyConnectedBluetoothOutput(manager)
    val map = Arguments.createMap()
    map.putString("route", activeRoute(manager))
    map.putBoolean("bluetoothAvailable", btDevice != null)
    val btName = btDevice?.productName?.toString()?.takeIf { it.isNotBlank() }
    if (btName != null) map.putString("bluetoothName", btName) else map.putNull("bluetoothName")
    map.putBoolean("switched", switched)
    return map
  }

  private fun applyRoute(manager: AudioManager, route: String): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = manager.availableCommunicationDevices
      when (route) {
        "bluetooth" -> {
          val bt = findBluetoothCommDevice(manager) ?: return false
          @Suppress("DEPRECATION")
          manager.isSpeakerphoneOn = false
          val ok = manager.setCommunicationDevice(bt)
          if (!ok && manager.isBluetoothScoAvailableOffCall) {
            @Suppress("DEPRECATION")
            manager.startBluetoothSco()
            @Suppress("DEPRECATION")
            manager.isBluetoothScoOn = true
          }
          return true
        }
        "speaker" -> {
          try {
            @Suppress("DEPRECATION")
            if (manager.isBluetoothScoOn) {
              manager.stopBluetoothSco()
              manager.isBluetoothScoOn = false
            }
          } catch (_: Exception) {}
          val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
          if (speaker != null) {
            manager.setCommunicationDevice(speaker)
          }
          @Suppress("DEPRECATION")
          manager.isSpeakerphoneOn = true
          return true
        }
        else -> {
          try {
            @Suppress("DEPRECATION")
            if (manager.isBluetoothScoOn) {
              manager.stopBluetoothSco()
              manager.isBluetoothScoOn = false
            }
          } catch (_: Exception) {}
          val target = devices.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
              it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
              it.type == AudioDeviceInfo.TYPE_USB_HEADSET
          } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
          if (target != null) {
            manager.setCommunicationDevice(target)
          } else {
            manager.clearCommunicationDevice()
          }
          @Suppress("DEPRECATION")
          manager.isSpeakerphoneOn = false
          return true
        }
      }
    }

    // Legacy Android (< Android 12)
    return when (route) {
      "bluetooth" -> {
        val hasBt = findAnyConnectedBluetoothOutput(manager) != null || manager.isBluetoothScoAvailableOffCall
        if (!hasBt) return false
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = false
        @Suppress("DEPRECATION")
        manager.startBluetoothSco()
        @Suppress("DEPRECATION")
        manager.isBluetoothScoOn = true
        true
      }
      "speaker" -> {
        try {
          @Suppress("DEPRECATION")
          manager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          manager.isBluetoothScoOn = false
        } catch (_: Exception) {}
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = true
        true
      }
      else -> {
        try {
          @Suppress("DEPRECATION")
          manager.stopBluetoothSco()
          @Suppress("DEPRECATION")
          manager.isBluetoothScoOn = false
        } catch (_: Exception) {}
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = false
        true
      }
    }
  }

  /**
   * Starts call audio routing.
   * CRITICAL: If a Bluetooth audio device is already connected, automatically keep/route
   * the call through Bluetooth and NEVER disconnect or override it with Speaker.
   */
  @ReactMethod
  fun startCallAudio(defaultSpeaker: Boolean, promise: Promise) {
    try {
      val manager = audioManager()
      if (manager == null) {
        val fallback = Arguments.createMap()
        fallback.putString("route", if (defaultSpeaker) "speaker" else "earpiece")
        fallback.putBoolean("bluetoothAvailable", false)
        fallback.putNull("bluetoothName")
        fallback.putBoolean("switched", false)
        promise.resolve(fallback)
        return
      }
      requestFocus(manager)
      manager.mode = AudioManager.MODE_IN_COMMUNICATION

      val connectedBt = findAnyConnectedBluetoothOutput(manager)
      if (connectedBt != null) {
        // Preserve already-connected Bluetooth device automatically
        applyRoute(manager, "bluetooth")
      } else {
        applyRoute(manager, if (defaultSpeaker) "speaker" else "earpiece")
      }
      promise.resolve(buildAudioState(manager, true))
    } catch (e: Exception) {
      promise.reject("AUDIO_START_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setAudioRoute(route: String, promise: Promise) {
    try {
      val manager = audioManager()
      if (manager == null) {
        val fallback = Arguments.createMap()
        fallback.putString("route", "earpiece")
        fallback.putBoolean("bluetoothAvailable", false)
        fallback.putNull("bluetoothName")
        fallback.putBoolean("switched", false)
        promise.resolve(fallback)
        return
      }
      if (manager.mode != AudioManager.MODE_IN_COMMUNICATION) {
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
      }
      val switched = applyRoute(manager, route.lowercase())
      promise.resolve(buildAudioState(manager, switched))
    } catch (e: Exception) {
      promise.reject("AUDIO_ROUTE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun getAudioState(promise: Promise) {
    try {
      val manager = audioManager()
      if (manager == null) {
        val fallback = Arguments.createMap()
        fallback.putString("route", "earpiece")
        fallback.putBoolean("bluetoothAvailable", false)
        fallback.putNull("bluetoothName")
        fallback.putBoolean("switched", true)
        promise.resolve(fallback)
        return
      }
      promise.resolve(buildAudioState(manager, true))
    } catch (e: Exception) {
      promise.reject("AUDIO_STATE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setSpeakerphoneOn(enabled: Boolean, promise: Promise) {
    try {
      val manager = audioManager()
      if (manager == null) {
        promise.resolve(false)
        return
      }
      if (manager.mode != AudioManager.MODE_IN_COMMUNICATION) {
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
      }
      if (enabled) {
        applyRoute(manager, "speaker")
      } else if (findAnyConnectedBluetoothOutput(manager) != null) {
        applyRoute(manager, "bluetooth")
      } else {
        applyRoute(manager, "earpiece")
      }
      promise.resolve(enabled)
    } catch (e: Exception) {
      promise.reject("SPEAKER_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCallAudio(promise: Promise) {
    try {
      val manager = audioManager()
      if (manager != null) {
        try {
          @Suppress("DEPRECATION")
          if (manager.isBluetoothScoOn) {
            manager.stopBluetoothSco()
            manager.isBluetoothScoOn = false
          }
        } catch (_: Exception) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          manager.clearCommunicationDevice()
        }
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn = false
        manager.mode = AudioManager.MODE_NORMAL
        abandonFocus(manager)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("AUDIO_STOP_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun isSpeakerphoneOn(promise: Promise) {
    try {
      val manager = audioManager()
      promise.resolve(manager != null && activeRoute(manager) == "speaker")
    } catch (e: Exception) {
      promise.reject("SPEAKER_STATUS_ERROR", e.message, e)
    }
  }

  private fun requestFocus(manager: AudioManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attrs)
        .setAcceptsDelayedFocusGain(false)
        .build()
      audioFocusRequest = request
      manager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      manager.requestAudioFocus(
        null,
        AudioManager.STREAM_VOICE_CALL,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
      )
    }
  }

  private fun abandonFocus(manager: AudioManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
      audioFocusRequest = null
    } else {
      @Suppress("DEPRECATION")
      manager.abandonAudioFocus(null)
    }
  }
}
