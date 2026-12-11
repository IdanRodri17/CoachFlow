// components/ui/KeyboardForm.tsx — P39: the keyboard over main-screen forms on Android.
//
// KeyboardProvider (app/_layout.tsx, P38) takes the keyboard over, so Android
// no longer resizes the screen for it wherever the app draws edge to edge:
// Android 15+ always, and a store build on every version. A plain ScrollView
// then leaves the focused field, and any bar at the bottom, under the
// keyboard. FormScrollView scrolls the focused field above the keyboard
// (keyboard-controller's KeyboardAwareScrollView, which also lets the content
// scroll clear of it) and KeyboardFooter lifts a bottom bar onto the keyboard
// (KeyboardStickyView).
//
// Left as before:
// - iOS: a plain ScrollView; each screen's own KeyboardAvoidingView or
//   `automaticallyAdjustKeyboardInsets` keeps handling the keyboard.
// - Expo Go on Android 14 and older: its window isn't edge to edge, so Android
//   still resizes it for the keyboard, and handling it here too would count
//   the keyboard twice.
//
// Sheets don't need this: the kit's Sheet pads itself by the keyboard (P38).
// Never put the library's KeyboardAvoidingView inside a Modal: it measures
// against the main window and lifts a sheet about twice too far.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Platform,
  ScrollView,
  View,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import {
  KeyboardAwareScrollView,
  KeyboardEvents,
  KeyboardStickyView,
  useWindowDimensions as useAppWindow,
} from "react-native-keyboard-controller";

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** True where the keyboard covers the screen instead of resizing it. */
export const KEYBOARD_OVERLAYS_SCREEN = Platform.OS === "android" && !(isExpoGo && Number(Platform.Version) < 35);

/** Room kept between the focused field and the keyboard (or the bar on it). */
const FIELD_GAP = 16;

/** A form's ScrollView. `bottomOffset`: the height of a KeyboardFooter that
 * rides the keyboard below this list, so the focused field clears it too. */
export function FormScrollView({ bottomOffset = 0, ...props }: ScrollViewProps & { bottomOffset?: number }) {
  if (!KEYBOARD_OVERLAYS_SCREEN) return <ScrollView {...props} />;
  return <KeyboardAwareScrollView bottomOffset={bottomOffset + FIELD_GAP} {...props} />;
}

/** A bar under a FormScrollView (the session form's summary + save). Where
 * the keyboard covers the screen, it rides on top of the keyboard, whatever
 * is below it (the tab bar); its place in the layout stays put. */
export function KeyboardFooter({
  style,
  onLayout,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  // The bar's place in the layout. It never moves; the sticky view inside it does.
  const place = useRef<ViewInstance>(null);
  // The window keyboard-controller measures the keyboard against.
  const { height: windowHeight } = useAppWindow();
  // From the bar's bottom down to the window's bottom (the tab bar): the
  // keyboard covers that much before it reaches the bar.
  const [gap, setGap] = useState(0);

  // React Native's own measure. Its page coordinates start at the app's root,
  // the window's top here (edge to edge), and include the native header
  // (react-native-screens corrects the layout for it). Not the library's
  // KeyboardAvoidingView: its native position lookup didn't find the view in
  // this app, and its fallback (the position inside the screen, without the
  // header) left the bar ~80 dp under the keyboard (Android 16, P39).
  const measure = useCallback(() => {
    place.current?.measure((_x, _y, _width, height, _pageX, pageY) => {
      setGap(Math.max(0, windowHeight - (pageY + height)));
    });
  }, [windowHeight]);

  // Measured again each time the keyboard opens, once the screen has settled.
  useEffect(() => {
    if (!KEYBOARD_OVERLAYS_SCREEN) return;
    const sub = KeyboardEvents.addListener("keyboardWillShow", measure);
    return () => sub.remove();
  }, [measure]);

  if (!KEYBOARD_OVERLAYS_SCREEN) {
    return (
      <View style={style} onLayout={onLayout}>
        {children}
      </View>
    );
  }
  return (
    <View
      ref={place}
      collapsable={false}
      onLayout={(e) => {
        onLayout?.(e);
        measure();
      }}
    >
      <KeyboardStickyView offset={{ opened: gap }} style={style}>
        {children}
      </KeyboardStickyView>
    </View>
  );
}
