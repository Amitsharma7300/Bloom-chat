package com.indiery1235.bloomchatmobile

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.*

@Suppress("DEPRECATION")
class CallAudioModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private var active = false
  private var previousMode = AudioManager.MODE_NORMAL
  private var previousSpeaker = false
  private var previousVolumeStream = AudioManager.USE_DEFAULT_STREAM_TYPE
  private var focus: AudioFocusRequest? = null
  private val focusListener = AudioManager.OnAudioFocusChangeListener { }
  override fun getName() = "CallAudioModule"

  private fun devices(): List<AudioDeviceInfo> = try {
    if (Build.VERSION.SDK_INT >= 31) audio.availableCommunicationDevices else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
  } catch (_: SecurityException) { emptyList() }
  private fun bluetooth(device: AudioDeviceInfo): Boolean = device.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
    (Build.VERSION.SDK_INT >= 31 && (device.type == AudioDeviceInfo.TYPE_BLE_HEADSET || device.type == AudioDeviceInfo.TYPE_BLE_SPEAKER))
  private fun actualRoute(): String {
    if (Build.VERSION.SDK_INT >= 31) {
      val device = audio.communicationDevice
      if (device != null) return when {
        bluetooth(device) -> "bluetooth"
        device.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
        else -> "earpiece"
      }
    }
    return if (audio.isBluetoothScoOn) "bluetooth" else if (audio.isSpeakerphoneOn) "speaker" else "earpiece"
  }
  private fun state(target: String? = null): WritableMap {
    val route = actualRoute()
    val bt = devices().firstOrNull { bluetooth(it) }
    return Arguments.createMap().apply {
      putString("route", route)
      putBoolean("bluetoothAvailable", bt != null)
      putString("bluetoothName", bt?.productName?.toString())
      putBoolean("switched", target == null || route == target)
    }
  }
  private fun begin() {
    if (active) return
    previousMode = audio.mode
    previousSpeaker = audio.isSpeakerphoneOn
    context.currentActivity?.let { previousVolumeStream = it.volumeControlStream; it.volumeControlStream = AudioManager.STREAM_VOICE_CALL }
    if (Build.VERSION.SDK_INT >= 26) {
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setOnAudioFocusChangeListener(focusListener).build()
      audio.requestAudioFocus(focus!!)
    } else audio.requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    active = true
  }
  private fun select(route: String): Boolean {
    if (Build.VERSION.SDK_INT >= 31) {
      val device = devices().firstOrNull {
        when (route) {
          "speaker" -> it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
          "bluetooth" -> bluetooth(it)
          else -> it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
        }
      } ?: return false
      return audio.setCommunicationDevice(device)
    }
    if (route == "bluetooth") {
      if (devices().none { bluetooth(it) }) return false
      audio.isSpeakerphoneOn = false
      audio.startBluetoothSco()
      audio.isBluetoothScoOn = true
    } else {
      audio.stopBluetoothSco()
      audio.isBluetoothScoOn = false
      audio.isSpeakerphoneOn = route == "speaker"
    }
    return true
  }
  private fun switchRoute(route: String, promise: Promise) {
    try {
      begin()
      val accepted = select(route)
      handler.postDelayed({
        try { promise.resolve(state(route).apply { if (!accepted || !active) putBoolean("switched", false) }) }
        catch (error: Exception) { promise.reject("CALL_AUDIO_STATE", error) }
      }, 350)
    } catch (error: Exception) { promise.reject("CALL_AUDIO_ROUTE", error) }
  }
  @ReactMethod fun startCallAudio(defaultSpeaker: Boolean, promise: Promise) { handler.post {
    val route = if (devices().any { bluetooth(it) }) "bluetooth" else if (defaultSpeaker) "speaker" else "earpiece"
    switchRoute(route, promise)
  } }
  @ReactMethod fun setAudioRoute(route: String, promise: Promise) { handler.post {
    if (route !in listOf("speaker", "earpiece", "bluetooth")) promise.reject("CALL_AUDIO_ROUTE", "Unknown audio output")
    else switchRoute(route, promise)
  } }
  @ReactMethod fun getAudioState(promise: Promise) { handler.post {
    try { promise.resolve(state()) } catch (error: Exception) { promise.reject("CALL_AUDIO_STATE", error) }
  } }
  private fun restore() {
    if (!active) return
    active = false
    if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice()
    else { audio.stopBluetoothSco(); audio.isBluetoothScoOn = false; audio.isSpeakerphoneOn = previousSpeaker }
    audio.mode = previousMode
    if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) }
    else audio.abandonAudioFocus(focusListener)
    focus = null
    context.currentActivity?.volumeControlStream = previousVolumeStream
  }
  @ReactMethod fun stopCallAudio(promise: Promise) { handler.post {
    try { restore(); promise.resolve(true) } catch (error: Exception) { promise.reject("CALL_AUDIO_STOP", error) }
  } }
  override fun invalidate() { handler.post { try { restore() } catch (_: Exception) { } }; super.invalidate() }
}
