/** Minus and plus move a weight or litre amount by 0.1 without float drift. */
import { expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { mount } from '../../test-utils/mount.tsx';
import { TextField } from './TextField.tsx';
import { isWeightOrLitre } from './Stepped.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

function Field({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  return <TextField label="Milk" unit="L" value={value} onChangeText={setValue} stepper={{ max: 1 }} testID="amount" />;
}

const value = () => screen.getByTestId('amount').props.value as string;
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await act(async () => {});
};

it('steps by 0.1 and stops at zero and at max', async () => {
  await mount(<Field start="" />);
  expect(screen.getByTestId('amount-minus').props.accessibilityState.disabled).toBe(true);
  for (let i = 0; i < 3; i++) await press('amount-plus');
  expect(value()).toBe('0.3');
  await press('amount-minus');
  expect(value()).toBe('0.2');
});

it('keeps a second decimal and does not pass max', async () => {
  await mount(<Field start="0.95" />);
  await press('amount-plus');
  expect(value()).toBe('1');
  expect(screen.getByTestId('amount-plus').props.accessibilityState.disabled).toBe(true);
});

it('knows which stock units are weights or litres', () => {
  expect(['kg', 'L', 'ltr'].every(isWeightOrLitre)).toBe(true);
  expect(['pcs', 'ml', undefined].some(isWeightOrLitre)).toBe(false);
});
