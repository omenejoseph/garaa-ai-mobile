import { Href, Link, type LinkProps } from 'expo-router';
import { openBrowserAsync, WebBrowserPresentationStyle } from 'expo-web-browser';
import { type ComponentType } from 'react';
import type { GestureResponderEvent } from 'react-native';

type Props = Omit<LinkProps, 'href'> & { href: Href & string };

const RouterLink = Link as unknown as ComponentType<Props>;

export function ExternalLink({ href, ...rest }: Props) {
  return (
    <RouterLink
      target="_blank"
      {...rest}
      href={href}
      onPress={async (event: GestureResponderEvent) => {
        if (process.env.EXPO_OS !== 'web') {
          // Prevent the default behavior of linking to the default browser on native.
          event.preventDefault();
          // Open the link in an in-app browser.
          await openBrowserAsync(href, {
            presentationStyle: WebBrowserPresentationStyle.AUTOMATIC,
          });
        }
      }}
    />
  );
}

