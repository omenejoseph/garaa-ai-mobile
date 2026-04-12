/** Central keys for AsyncStorage-backed app state. */

export const AUTH_SESSION_KEY = 'garaaai.auth.session';
export const AUTH_LAST_EMAIL_KEY = 'garaaai.auth.lastEmail';

/** Set when the user finishes the pre–sign-in welcome carousel (`1` = done). */
export const PRE_AUTH_ONBOARDING_COMPLETE_KEY = 'garaaai.pre_auth_onboarding.v1.completed';

export const REGISTERED_EXPO_PUSH_TOKEN_KEY = 'garaaai.push.registeredExpoToken';

/** User id for whom we already showed the one-time post-login Garaa+ screen (see RootNavigator). */
export const SUBSCRIBE_INITIAL_PITCH_SHOWN_USER_ID_KEY = 'garaaai.subscribe.initialPitchShownUserId';
