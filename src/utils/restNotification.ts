import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const CHANNEL_ID = 'rest-timer';

// Suppress the notification banner/sound when the app is in the foreground —
// the interval already fires Vibration.vibrate() directly in that case.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: false,
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Text shown by the system, in the app's language (passed in by the screen). */
export interface RestNotificationText {
  channelName: string;
  title: string;
  body: string;
}

async function ensureChannel(channelName: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Re-registering an existing channel updates its user-visible name.
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: channelName,
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 400, 200, 400],
    sound: null,
    enableLights: false,
  });
}

let pendingId: string | null = null;

/** Call once on app mount to acquire permission and set up the channel. */
export async function initRestNotifications(text: RestNotificationText): Promise<void> {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && canAskAgain) {
    await Notifications.requestPermissionsAsync();
  }
  await ensureChannel(text.channelName);
}

/** Schedule a vibration notification to fire `seconds` from now. */
export async function scheduleRestEndNotification(
  seconds: number, text: RestNotificationText,
): Promise<void> {
  await cancelRestEndNotification();
  if (seconds <= 0) return;
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;

  pendingId = await Notifications.scheduleNotificationAsync({
    content: {
      title: text.title,
      body: text.body,
      ...(Platform.OS === 'android' && { channelId: CHANNEL_ID }),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds,
    },
  });
}

/** Cancel any pending rest notification (safe to call when none is pending). */
export async function cancelRestEndNotification(): Promise<void> {
  if (!pendingId) return;
  await Notifications.cancelScheduledNotificationAsync(pendingId).catch(() => {});
  pendingId = null;
}
