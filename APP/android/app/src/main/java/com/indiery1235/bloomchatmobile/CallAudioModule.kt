package com.indiery1235.bloomchatmobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class CallAudioModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private var audioFocusRequest: AudioFocusRequest? = null

  override fun getName(): String = "CallAudioModule"

  private fun audioManager(): AudioManager? =
    reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  @ReactMethod
  fun startCallAudio(speakerOn: Boolean, promise: Promise) {
    try {
      val manager = audioManager()
      if (manager == null) {
        promise.resolve(false)
        return
      }
      requestFocus(manager)
      manager.mode = AudioManager.MODE_IN_COMMUNICATION
      applySpeakerRoute(manager, speakerOn)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("AUDIO_START_ERROR", e.message, e)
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
      applySpeakerRoute(manager, enabled)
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
      if (manager == null) {
        promise.resolve(false)
        return
      }
      val active = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        manager.communicationDevice?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      } else {
        @Suppress("DEPRECATION")
        manager.isSpeakerphoneOn
      }
      promise.resolve(active)
    } catch (e: Exception) {
      promise.reject("SPEAKER_STATUS_ERROR", e.message, e)
    }
  }

  private fun applySpeakerRoute(manager: AudioManager, speakerOn: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = manager.availableCommunicationDevices
      val target = if (speakerOn) {
        devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      } else {
        devices.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
            it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
            it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
      }
      if (target != null) {
        manager.setCommunicationDevice(target)
      } else if (!speakerOn) {
        manager.clearCommunicationDevice()
      }
    }
    // Also update legacy flag for broad OEM compatibility
    @Suppress("DEPRECATION")
    manager.isSpeakerphoneOn = speakerOn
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
