# Sign-in in Expo and React Native

```typescript
import * as WebBrowser from 'expo-web-browser'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient, AsyncStorageAdapter } from '@blinkdotnew/sdk'

const blink = createClient({
  projectId: process.env.EXPO_PUBLIC_BLINK_PROJECT_ID!,
  publishableKey: process.env.EXPO_PUBLIC_BLINK_PUBLISHABLE_KEY!,
  auth: { mode: 'headless', webBrowser: WebBrowser },
  storage: new AsyncStorageAdapter(AsyncStorage),
})
```

A mobile app that shares its web app's data space (same users and rows) sets `EXPO_PUBLIC_BLINK_PROJECT_ID` and the publishable key to the data space's id and key, not the mobile app's own. More: `blink skills get database --ref data-spaces`.
