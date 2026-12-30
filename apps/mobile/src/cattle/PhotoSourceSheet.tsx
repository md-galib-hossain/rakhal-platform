/** Small chooser for an animal photo: camera, gallery and, when there is one to remove, remove. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { pickPhoto, type PhotoSource } from './animal-photo.ts';

export interface PhotoSourceSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Called with the local file after the sheet has closed itself. */
  onPicked: (uri: string) => void;
  onRemove?: () => void;
  /** Defaults to the animal photo title. */
  title?: string;
  aspect?: [number, number];
}

export function PhotoSourceSheet({ visible, onClose, onPicked, onRemove, title, aspect }: PhotoSourceSheetProps) {
  const { t } = useLocale();
  const [error, setError] = useState<'denied' | 'failed' | null>(null);
  const picking = useRef(false);

  useEffect(() => {
    if (!visible) setError(null);
  }, [visible]);

  const choose = async (source: PhotoSource) => {
    if (picking.current) return;
    picking.current = true;
    setError(null);
    const result = await pickPhoto(source, aspect);
    picking.current = false;
    if (result.status === 'picked') {
      onClose();
      onPicked(result.uri);
    } else if (result.status === 'canceled') {
      onClose();
    } else {
      setError(result.status);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="photo-source-sheet">
      <SheetTitle>{title ?? t('cattle.photo.title')}</SheetTitle>
      {error ? (
        <Text role="body" color="destructiveText" accessibilityLiveRegion="polite" testID="photo-source-error">
          {t(error === 'denied' ? 'cattle.photo.cameraDenied' : 'cattle.photo.pickFailed')}
        </Text>
      ) : null}
      <View style={{ gap: 8 }}>
        <Button
          label={t('cattle.photo.camera')}
          variant="secondary"
          onPress={() => void choose('camera')}
          testID="photo-source-camera"
        />
        <Button
          label={t('cattle.photo.gallery')}
          variant="secondary"
          onPress={() => void choose('gallery')}
          testID="photo-source-gallery"
        />
        {onRemove ? (
          <Button
            label={t('cattle.photo.remove')}
            variant="destructive"
            onPress={() => {
              onClose();
              onRemove();
            }}
            testID="photo-source-remove"
          />
        ) : null}
        <Button label={t('cattle.add.cancel')} variant="ghost" onPress={onClose} testID="photo-source-cancel" />
      </View>
    </SheetModal>
  );
}
