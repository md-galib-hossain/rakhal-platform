/**
 * The animal's photo, or its tinted initial when there is none or it cannot load (expired link, never seen offline).
 * The image is cached on disk under the asset id, so a photo seen once still shows after its signed URL expires.
 */
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/primitives/Text.tsx';
import type { AvatarTintColors } from './avatar-tint.ts';
import type { CattlePhoto } from './cattle-model.ts';

export interface AnimalAvatarProps {
  photo: CattlePhoto | null | undefined;
  initial: string;
  tint: AvatarTintColors;
  size: number;
  borderRadius: number;
  borderColor?: string;
  fontSize?: number;
  testID?: string;
}

export function AnimalAvatar({ photo, initial, tint, size, borderRadius, borderColor, fontSize = 20, testID }: AnimalAvatarProps) {
  // Keyed by URL: a refreshed link is tried again.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shown = photo && photo.url !== failedUrl ? photo : null;

  return (
    <View
      testID={testID}
      style={{
        width: size,
        height: size,
        borderRadius,
        borderWidth: borderColor ? 1 : 0,
        borderColor,
        backgroundColor: tint.bg,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <Text role="title" style={{ color: tint.text, fontWeight: '800', fontSize }}>
        {initial}
      </Text>
      {shown ? (
        <Image
          testID={testID ? `${testID}-image` : undefined}
          source={{ uri: shown.url, cacheKey: shown.assetId }}
          recyclingKey={shown.assetId}
          contentFit="cover"
          accessible={false}
          onError={() => setFailedUrl(shown.url)}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </View>
  );
}
