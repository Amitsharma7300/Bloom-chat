import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView as RNKeyboardAvoidingView, LayoutChangeEvent, Platform, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View } from './ThemedPrimitives';
import { useKeyboard } from '../lib/useKeyboard';

interface Props {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  keyboardVerticalOffset?: number;
  enabled?: boolean;
}

/**
 * Reliable keyboard avoidance across iOS, Android 11-14 (adjustResize),
 * Android 15+ edge-to-edge (where adjustResize is ignored by the OS),
 * and React Native <Modal> dialogs — without double-padding.
 */
export default function KeyboardSafeView({
  children,
  style,
  keyboardVerticalOffset = 0,
  enabled = true,
}: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const baseHeightRef = useRef(0);
  const [frame, setFrame] = useState<{ y: number; height: number } | null>(null);

  if (Platform.OS === 'web' || !enabled) {
    return <View style={style}>{children}</View>;
  }

  if (Platform.OS === 'ios') {
    return (
      <RNKeyboardAvoidingView
        style={style}
        behavior="padding"
        keyboardVerticalOffset={keyboardVerticalOffset}
      >
        {children}
      </RNKeyboardAvoidingView>
    );
  }

  const handleLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    if (!keyboard.visible && height > 0) {
      baseHeightRef.current = height;
    }
    setFrame((prev) => (prev && prev.y === y && prev.height === height ? prev : { y, height }));
  };

  let paddingBottom = 0;
  if (keyboard.visible && keyboard.height > 0) {
    const currentHeight = frame?.height ?? 0;
    const baseHeight = baseHeightRef.current;
    // Detect whether Android adjustResize already shrunk this container's window
    const osAlreadyResized =
      baseHeight > 0 && currentHeight > 0 && baseHeight - currentHeight >= keyboard.height * 0.45;

    if (!osAlreadyResized) {
      const frameBottom = frame ? frame.y + frame.height : 0;
      const overlap =
        frameBottom > 0 && keyboard.screenY > 0
          ? Math.max(0, frameBottom - (keyboard.screenY - keyboardVerticalOffset))
          : 0;
      // On Android 15 edge-to-edge, screenY = windowHeight - imeBottom, so overlap equals imeBottom.
      // Fallback to keyboard.height + insets.bottom if an OEM ROM doesn't update screenY.
      paddingBottom =
        overlap >= keyboard.height * 0.45
          ? overlap
          : Math.max(0, keyboard.height + insets.bottom - keyboardVerticalOffset);
    }
  }

  return (
    <View onLayout={handleLayout} style={[style, paddingBottom > 0 ? { paddingBottom } : null]}>
      {children}
    </View>
  );
}
