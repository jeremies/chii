import { embedded, rtc } from './target/config';
import connectRtc from './target/connectRtc';
import connectServer from './target/connectServer';
import connectIframe from './target/connectIframe';
import chobitsu from 'chobitsu';
import { bootReduxInspector } from './target/reduxInspector';

try {
  bootReduxInspector();
} catch {
  // A store hook must not block the remote console.
}

if (!embedded) {
  if (rtc) {
    connectRtc();
  } else {
    connectServer();
  }
} else {
  connectIframe();
}

module.exports = {
  chobitsu,
};
