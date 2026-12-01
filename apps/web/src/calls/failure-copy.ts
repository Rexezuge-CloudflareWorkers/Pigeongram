import { t } from '../i18n';

/**
Visible copy for the call's diagnostics.

The crypto modules throw plain English `Error`s: that is what a developer
reads in a console, and those modules stay free of i18next. A call's overlay
renders the message to the reader, though, so the display boundary translates
the known diagnostics here. A mapped message has no `t()` call at the throw
site, and the English default is byte-identical to the diagnostic it names —
`validate:locales` checks both.

An unmapped message (a bridge refusal, a browser's WebRTC error) is passed
through untouched: it is not ours to translate.
*/
export function callFailureText(message: string): string | null {
  switch (message) {
    case 'The Call Key Must Be 256 Bytes Wide': {
      return t('errors.callKeyWidth', 'The Call Key Must Be 256 Bytes Wide');
    }
    case 'Negative Value': {
      return t('errors.callNegativeValue', 'Negative Value');
    }
    case 'Value Does Not Fit': {
      return t('errors.callValueDoesNotFit', 'Value Does Not Fit');
    }
    case 'Modulus Must Be Positive': {
      return t('errors.callModulusNotPositive', 'Modulus Must Be Positive');
    }
    case 'The Diffie-Hellman Prime Is Not 2048 Bits Wide': {
      return t('errors.callPrimeWidth', 'The Diffie-Hellman Prime Is Not 2048 Bits Wide');
    }
    case 'The Diffie-Hellman Prime Is Not Prime': {
      return t('errors.callPrimeNotPrime', 'The Diffie-Hellman Prime Is Not Prime');
    }
    case 'The Diffie-Hellman Generator Is Out Of Range': {
      return t('errors.callGeneratorOutOfRange', 'The Diffie-Hellman Generator Is Out Of Range');
    }
    case 'The Diffie-Hellman Generator Does Not Generate A Large Subgroup': {
      return t('errors.callGeneratorSubgroup', 'The Diffie-Hellman Generator Does Not Generate A Large Subgroup');
    }
    case 'The Diffie-Hellman Generator Is Not A Quadratic Residue': {
      return t('errors.callGeneratorNotResidue', 'The Diffie-Hellman Generator Is Not A Quadratic Residue');
    }
    case "The Peer's Diffie-Hellman Value Is Out Of Range": {
      return t('errors.callPeerValueOutOfRange', "The Peer's Diffie-Hellman Value Is Out Of Range");
    }
    case "The Peer's Diffie-Hellman Value Is In The Wrong Subgroup": {
      return t('errors.callPeerValueWrongSubgroup', "The Peer's Diffie-Hellman Value Is In The Wrong Subgroup");
    }
    case "The Peer's Key Exchange Value Does Not Match Its Commitment": {
      return t('errors.callCommitmentMismatch', "The Peer's Key Exchange Value Does Not Match Its Commitment");
    }
    case 'The Key Fingerprint Does Not Match': {
      return t('errors.callFingerprintMismatch', 'The Key Fingerprint Does Not Match');
    }
    case 'The Diffie-Hellman Prime Did Not Arrive Intact': {
      return t('errors.callPrimeNotIntact', 'The Diffie-Hellman Prime Did Not Arrive Intact');
    }
    case "The Callee's Key Exchange Value Did Not Arrive Intact": {
      return t('errors.callCalleeValueNotIntact', "The Callee's Key Exchange Value Did Not Arrive Intact");
    }
    case "The Call Did Not Carry The Caller's Key Exchange Value": {
      return t('errors.callMissingCallerValue', "The Call Did Not Carry The Caller's Key Exchange Value");
    }
    case "The Caller's Key Exchange Value Did Not Arrive Intact": {
      return t('errors.callCallerValueNotIntact', "The Caller's Key Exchange Value Did Not Arrive Intact");
    }
    default: {
      return null;
    }
  }
}
