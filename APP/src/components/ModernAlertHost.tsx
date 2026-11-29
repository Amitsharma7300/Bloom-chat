import React, { useEffect, useState } from 'react';
import { Alert as NativeAlert, Modal, StyleSheet } from 'react-native';
import { Ionicons, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { palette } from '../constants/theme';

type AlertButton = { text?: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' };
type AlertRequest = { title: string; message: string; buttons: AlertButton[] };
type NativeAlertFunction = typeof NativeAlert.alert;

export default function ModernAlertHost() {
  const [request, setRequest] = useState<AlertRequest | null>(null);

  useEffect(() => {
    const original = NativeAlert.alert;
    NativeAlert.alert = ((title: string, message?: string, buttons?: AlertButton[]) => {
      setRequest({ title, message: message ?? '', buttons: buttons?.length ? buttons : [{ text: 'OK' }] });
    }) as NativeAlertFunction;
    return () => { NativeAlert.alert = original; };
  }, []);

  const close = (button?: AlertButton) => {
    setRequest(null);
    if (button?.onPress) setTimeout(button.onPress, 0);
  };

  return (
    <Modal visible={request !== null} transparent statusBarTranslucent animationType="fade" onRequestClose={() => close()}>
      <View style={styles.shade}>
        <View style={styles.card}>
          <View style={styles.icon}><Ionicons name="sparkles" size={22} color="#FFFFFF" /></View>
          <Text style={styles.title}>{request?.title}</Text>
          {Boolean(request?.message) && <Text style={styles.message}>{request?.message}</Text>}
          <View style={[styles.actions, (request?.buttons.length ?? 0) > 2 && styles.stacked]}>
            {request?.buttons.map((button, index) => {
              const destructive = button.style === 'destructive';
              const cancel = button.style === 'cancel';
              return (
                <TouchableOpacity
                  key={`${button.text ?? 'OK'}-${index}`}
                  accessibilityRole="button"
                  onPress={() => close(button)}
                  style={[styles.button, cancel && styles.cancelButton, destructive && styles.destructiveButton, (request?.buttons.length ?? 0) > 2 && styles.stackedButton]}
                >
                  <Text style={[styles.buttonText, cancel && styles.cancelText, destructive && styles.destructiveText]}>{button.text ?? 'OK'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(24,8,18,0.58)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, borderRadius: 26, backgroundColor: palette.canvas, padding: 22, alignItems: 'center', borderWidth: 1, borderColor: palette.line, elevation: 18 },
  icon: { width: 48, height: 48, borderRadius: 17, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { color: palette.ink, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  message: { color: palette.inkSoft, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 8 },
  actions: { alignSelf: 'stretch', flexDirection: 'row-reverse', gap: 9, marginTop: 20 },
  stacked: { flexDirection: 'column-reverse' },
  button: { flex: 1, minHeight: 44, paddingHorizontal: 15, borderRadius: 15, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  stackedButton: { flex: 0 },
  cancelButton: { backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.line },
  destructiveButton: { backgroundColor: palette.danger },
  buttonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  cancelText: { color: palette.inkSoft },
  destructiveText: { color: '#FFFFFF' },
});
