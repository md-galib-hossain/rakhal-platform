import { Image, type ImageSourcePropType } from 'react-native';
import type { IconProps } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const cameraSource = require('./camera.png') as ImageSourcePropType;

/**
 * Camera icon rendered from the owner's asset (camera.png, black line art, tinted by `color`).
 */
export function CameraIcon({ size = 24, color = 'currentColor' }: IconProps) {
  return (
    <Image
      testID="camera-icon"
      source={cameraSource}
      style={{
        width: size,
        height: size,
        tintColor: color === 'currentColor' ? undefined : color,
      }}
      resizeMode="contain"
    />
  );
}
