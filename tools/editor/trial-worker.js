// "Test with bots" in the browser: a module worker of the editor's page (browser.js) that runs one trial and ends
import { runTrial } from './trial-run.js';

onmessage = ({ data }) => { postMessage(runTrial(data)); close(); };
