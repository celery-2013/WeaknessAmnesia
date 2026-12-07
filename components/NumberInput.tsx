import React, { useEffect, useRef, useState } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { sanitizeDecimalInput, sanitizeIntegerInput } from '../src/i18n/format';

interface Props extends Omit<TextInputProps, 'value' | 'defaultValue' | 'onChangeText' | 'onEndEditing'> {
  /** Text to show initially / whenever the stored value changes. */
  initialText: string;
  /** Called when editing ends, with the sanitized text ("72.5", "" …). */
  onCommit: (text: string) => void;
  /** "decimal" (default) or "integer" (digits only, e.g. reps). */
  kind?: 'decimal' | 'integer';
  /** Allow a leading minus (assisted weight is typed/shown negative). */
  allowNegative?: boolean;
}

/**
 * Number field with ONE decimal convention everywhere: a period.
 * Phones set to Spanish or Portuguese often show a comma key on the number
 * pad; whatever is typed is normalized on every keystroke, so "72,5" becomes
 * "72.5" in the field itself and is never silently stored as 72.
 */
export default function NumberInput({
  initialText, onCommit, kind = 'decimal', allowNegative = false, ...rest
}: Props) {
  const [text, setText] = useState(initialText);
  const focused = useRef(false);

  // Follow external updates (e.g. a reload) unless the user is mid-edit.
  useEffect(() => {
    if (!focused.current) setText(initialText);
  }, [initialText]);

  return (
    <TextInput
      {...rest}
      keyboardType={kind === 'integer' ? 'number-pad' : 'decimal-pad'}
      value={text}
      onFocus={e => { focused.current = true; rest.onFocus?.(e); }}
      onChangeText={raw => setText(
        kind === 'integer' ? sanitizeIntegerInput(raw) : sanitizeDecimalInput(raw, allowNegative),
      )}
      onEndEditing={() => { focused.current = false; onCommit(text); }}
    />
  );
}
