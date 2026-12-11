// --- CONFIGURATION ---
const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzAf49O1bXDf6c9zndiY9oXoshDOAMU8UbdzKUiLyheoGeTgWW66xBJZIgpbeOWJNwV/exec";

const audio = new Audio();
const clickAudio = new Audio();
audio.crossOrigin = "anonymous";
clickAudio.crossOrigin = "anonymous";

let mediaRecorder, audioChunks = [], isRecording = false, isReviewing = false, recordedBlob = null;
let audioCtx, compressor, gainNode, source, cmdTimer = null;
let stateChangeLock = false; 

const dtmfFreqs = { "1": 697, "2": 770, "3": 852, "4": 697, "5": 770, "6": 852, "7": 697, "8": 770, "9": 852, "*": 941, "0": 941, "#": 941 };

function initAudioEngine() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        compressor = audioCtx.createDynamicsCompressor();
        gainNode = audioCtx.createGain();
        source = audioCtx.createMediaElementSource(audio);
        source.connect(gainNode); 
        gainNode.connect(compressor);
        compressor.connect(audioCtx.destination);
        compressor.threshold.setValueAtTime(-24, audioCtx.currentTime);
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
    audio.play().catch(() => {});
    clickAudio.play().catch(() => {});
}

function playDialTone(digit) {
    initAudioEngine();
    const freq = dtmfFreqs[digit]; if (!freq) return;
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, audioCtx.currentTime);
    g.gain.linearRampToValueAtTime(0.1, audioCtx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.2);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + 0.2);
}

function playVolumeChirp(level) {
    initAudioEngine();
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = 'sine'; osc.frequency.setValueAtTime(800, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(400, audioCtx.currentTime + 0.05);
    const chirpVol = 0.05 * (level + 1);
    g.gain.setValueAtTime(chirpVol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + 0.05);
}

function playVoicemailBeep() {
    const beep = audioCtx.createOscillator(), g = audioCtx.createGain();
    beep.frequency.setValueAtTime(1000, audioCtx.currentTime);
    g.gain.setValueAtTime(0.1, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);
    beep.connect(g); g.connect(audioCtx.destination);
    beep.start(); beep.stop(audioCtx.currentTime + 0.5);
}

function triggerRecoil(type = 'heavy') {
    const unit = document.getElementById('main-unit');
    if (unit) {
        unit.classList.remove('recoil', 'micro-recoil');
        void unit.offsetWidth;
        unit.classList.add(type === 'heavy' ? 'recoil' : 'micro-recoil');
    }
}

function startRecording() {
    const isSpanish = (currentLang === 'es');

    const line1 = isSpanish ? "¿Cuál es tu recuerdo" : "What is your favorite";
    const line2 = isSpanish ? "favorito de helado?" : "Ice Cream memory?";
    const listenLabel = isSpanish ? "ESCUCHA EL MENSAJE..." : "LISTEN TO PROMPT...";
    const readyLabel = isSpanish ? "PREPÁRATE..." : "GET READY...";
    const recLabel = isSpanish ? "● GRABANDO (ROJO=PARAR)" : "● REC (RED KEY STOPS)";
    const promptFile = isSpanish ? "ice_cream_memory_es.mp3" : "ice_cream_memory.mp3";

    // Show the question while the voice prompt plays
    updateLCD(line1, line2, listenLabel);

    const beginCountdown = () => {
        audio.onended = null;
        audio.onerror = null;

        updateLCD(line1, line2, `${readyLabel} 3`);

        setTimeout(() => {
            updateLCD(line1, line2, `${readyLabel} 2`);
        }, 1000);

        setTimeout(() => {
            updateLCD(line1, line2, `${readyLabel} 1`);
        }, 2000);

        setTimeout(() => {
            playVoicemailBeep();
            setTimeout(() => {
                navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
                    const types = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
                    const supportedType = types.find(t => MediaRecorder.isTypeSupported(t));
                    
                    mediaRecorder = new MediaRecorder(stream, { mimeType: supportedType }); 
                    audioChunks = []; 
                    isRecording = true;

                    const hashKey = document.getElementById('key-hash');
                    if(hashKey) hashKey.classList.add('recording-active');

                    mediaRecorder.ondataavailable = e => { if (e.data.size > 0) audioChunks.push(e.data); };
                    mediaRecorder.onstop = () => {
                        if(hashKey) hashKey.classList.remove('recording-active');
                        recordedBlob = new Blob(audioChunks, { type: supportedType }); 
                        
                        isReviewing = true;
                        updateLCD(
                            isSpanish ? "1:OIR #:ENVIAR" : "1:LISTEN #:SEND",
                            isSpanish ? "*:BORRAR" : "*:DISCARD",
                            isSpanish ? "REVISAR MENSAJE" : "REVIEW MESSAGE"
                        );
                        
                        // AUDIO ROUTE ENGINE OVERRIDE: Autoplays your fresh instructions based on selected language
                        setTimeout(() => { 
                            stateChangeLock = false; 
                            if (currentLang === 'es') {
                                playTrack(104); // Plays Spanish Review Prompts
                            } else {
                                playTrack(103); // Plays English Review Prompts
                            }
                        }, 500);
                    };
                    mediaRecorder.start();
                    updateLCD(line1, line2, recLabel);
                }).catch(() => { updateLCD("MIC ERROR", "CHECK PERMISSIONS", " "); });
            }, 600);
        }, 3000);
    };

    // Play the voice prompt, then start the countdown as soon as it finishes
    audio.pause();
    audio.currentTime = 0;
    audio.src = promptFile;
    audio.onended = beginCountdown;
    audio.onerror = beginCountdown;
    audio.play().catch(() => {
        beginCountdown();
    });
}

function uploadToDrive(blob) {
    const es = (currentLang === 'es');
    updateLCD(es ? "SUBIENDO..." : "UPLOADING...", es ? "ESPERE POR FAVOR" : "PLEASE WAIT", es ? "ENVIANDO..." : "SENDING...");
    const reader = new FileReader(); reader.readAsDataURL(blob);
    reader.onloadend = () => {
        fetch(GOOGLE_SCRIPT_URL, { 
            method: "POST", mode: "no-cors", 
            headers: { "Content-Type": "application/x-www-form-urlencoded" }, 
            body: "data=" + encodeURIComponent(reader.result) 
        })
        .then(() => { 
            updateLCD(es ? "MENSAJE ENVIADO" : "MESSAGE SENT", es ? "GRACIAS" : "THANK YOU", es ? "COMPLETO" : "COMPLETE"); 
            setTimeout(() => { if(isOffHook) playTrack(0); }, 2000); 
        });
    };
}

let isOffHook = false, isDirectoryOpen = false, isLanguageSelected = false, currentLang = 'en', inputString = "";
let currentTrackNum = 0, directoryIndex = 1, volIndex = 1;
const volLevels = [0.25, 0.50, 0.75, 1.0];

const baseUrl = "./";

const ui = {
    en: { d: "DIAL ARTIST #", r: "DIAL 5 FOR RANDOM", dual: "DIR:00# | MSJ:402#", nav: "4:< 5:RANDOM 6:> *:MENU", dn: "2:^ 8:v #:PLAY *:MENU", inv: "INVALID" },
    es: { d: "MARQUE NUMERO", r: "MARQUE 5 AL AZAR", dual: "DIR:00# | MSJ:402#", nav: "4:< ANT 5:AZAR 6:> SIG", dn: "2:^ 8:v #:TOCAR *:MENU", inv: "INVALIDO" }
};
// --- EXACT 1-TO-48 DIRECTORY LAYOUT DATA ARRAY ---
const directory = { 
    0: { title: "DIAL TONE", artist: "SYSTEM" }, 
    1: { title: "Peacocks Were Patient...", artist: "Alina Nguyễn" }, 
    2: { title: "Moon Tune", artist: "Aly Peeler & Friends" }, 
    3: { title: "Madeleine", artist: "Amélie Raoul" }, 
    4: { title: "Bottom of the Cup", artist: "Amy Haddad" }, 
    5: { title: "Drink Your Tea", artist: "Angelica Perez" }, 
    6: { title: "Who's Gonna Stand Up (Live)", artist: "BOLD NE (Neil Young)" }, 
    7: { title: "Alone.", artist: "Colton Schlines" }, 
    8: { title: "The Peace (A Cappella)", artist: "Conny Franko" }, 
    9: { title: "2+1", artist: "Dead Poets" }, 
    10: { title: "Childhood", artist: "Dereck Higgins" }, 
    11: { title: "Tea Now", artist: "Dex Arbor (ft. Flora J Griffith)" }, 
    12: { title: "Ocean Breath", artist: "Dmitrii Shaposhnikov" }, 
    13: { title: "Løve Surrøunding", artist: "ÈDÈM SOUL" }, 
    14: { title: "Son of the Soil", artist: "Gerard Pefung" }, 
    15: { title: "May Queen", artist: "Hair Person" }, 
    16: { title: "FOLK SONG #3", artist: "Higgins/Twelve" }, 
    17: { title: "Duniya", artist: "ID (Ilahi & DeLorenzo)" }, 
    18: { title: "In Comes the Light", artist: "Jenelle Betterman" }, 
    19: { title: "Alignment", artist: "Jewel Rodgers & Fredrik Serholt" }, 
    20: { title: "A Single Refugee Mom", artist: "Kam Bany" }, 
    21: { title: "Racecar", artist: "Kevin Paradise" }, 
    22: { title: "My Father Apologizes", artist: "Kimberly Nguyễn" }, 
    23: { title: "Gbandjo", artist: "Kusher Snazzy" }, 
    24: { title: "Pidgin", artist: "Lindsey Anne Baker" }, 
    25: { title: "For You & For Presence", artist: "Maritza N. Estrada" }, 
    26: { title: "Shimmering", artist: "Mary Lawson" }, 
    27: { title: "Amethyst", artist: "Melina" }, 
    28: { title: "Here We Are. All Is Still.", artist: "Meredith Ann Fuller" }, 
    29: { title: "An Act of Naming", artist: "Natasha Kessler" }, 
    30: { title: "Critic", artist: "Ol' Mo & Varmints" }, 
    31: { title: "A la", artist: "PSS (Pearl, Steve, Susan)" }, 
    32: { title: "“Snow Song”", artist: "Rayni Wekluk" }, 
    33: { title: "GLOW", artist: "Renca Dunn" }, 
    34: { title: "Unconditional Blues", artist: "Renzellous Brown" }, 
    35: { title: "Edgy Refugee", artist: "Rosine Selemani" }, 
    36: { title: "Excerpt: Bright Star", artist: "Sarah Rowe" }, 
    37: { title: "Folks", artist: "Sgt. Leisure" }, 
    38: { title: "Leaving the Brand Inspection Area", artist: "Spencer Wedberg" }, 
    39: { title: "The Debt", artist: "Spencer Wedberg" }, 
    40: { title: "FU Babies", artist: "Stacey Barelos" }, 
    41: { title: "To the Broken Few", artist: "Stolen Wolves" }, 
    42: { title: "7.12.26", artist: "Tessa V. Wedberg" }, 
    43: { title: "Hold On", artist: "The Mynabirds" }, 
    44: { title: "An Agnostic Maps Gods Own Country", artist: "Todd Robinson" }, 
    45: { title: "Against Distance", artist: "Trey Moody" }, 
    46: { title: "All Nighter", artist: "UN-T.I.L." }, 
    47: { title: "To Word Counts", artist: "Victoria Bogatz" }, 
    48: { title: "The Ocelot", artist: "Winston F. Schneider" },
    100: { title: "WELCOME GREETING", artist: "SYSTEM" }, 
    101: { title: "ENGLISH INSTRUCTIONS", artist: "SYSTEM" },
    102: { title: "INSTRUCCIONES", artist: "SYSTEM" },
    103: { title: "ENGLISH REVIEW", artist: "SYSTEM" }, // Added explicit map for 0103.mp3
    104: { title: "REPASO MENSAJE", artist: "SYSTEM" }  // Added explicit map for 0104.mp3
};
// --- 6. DISPLAY ENGINE ---
function writeLine(id, text, forceScroll = false) {
    const el = document.getElementById(id); if (!el) return;
    if (id === 'line1' || id === 'line4') { el.innerText = text; return; }
    if (forceScroll || text.length > 20) el.innerHTML = `<div class="scroll-wrap">${text}</div>`;
    else el.innerHTML = `<div>${text}</div>`;
}

function updateLCD(l2, l3, l4) { 
    let f = (currentTrackNum > 0 && currentTrackNum < 100 && !isDirectoryOpen) ? (l2.length > 20 || l3.length > 20) : false; 
    writeLine('line2', l2, f); writeLine('line3', l3, f); writeLine('line4', l4); 
}

function refreshDisplay() {
    const lang = ui[currentLang];
    if (!isLanguageSelected) updateLCD("1: ENGLISH", "2: ESPANOL", "SELECT LANGUAGE");
    else if (isDirectoryOpen) showDirectoryEntry();
   else if (isReviewing) {
    const es = (currentLang === 'es');
    updateLCD(es ? "1:OIR #:ENVIAR" : "1:LISTEN #:SEND", es ? "*:BORRAR" : "*:DISCARD", es ? "REVISAR MENSAJE" : "REVIEW MESSAGE");
}

    else if ((currentTrackNum === 0 || currentTrackNum > 100) && inputString === "") updateLCD(lang.d, lang.r, lang.dual);
    else if (currentTrackNum > 0 && currentTrackNum < 100 && inputString === "") { 
        const t = directory[currentTrackNum];
        updateLCD(`${currentTrackNum.toString().padStart(2,'0')} ${t.artist}`, t.title, lang.nav); 
    }
}

function toggleHandset() {
    initAudioEngine(); isOffHook = !isOffHook;
    const unit = document.getElementById('main-unit');
    clickAudio.src = baseUrl + "0099.mp3"; clickAudio.load(); clickAudio.play().catch(() => {});
    const f = document.getElementById('handset-flipper');
    if (isOffHook) {
        if(f) f.classList.add('up');
        if(unit) unit.classList.add('handset-up'); 
        isLanguageSelected = false; isReviewing = false; stateChangeLock = false;
        setTimeout(() => { playTrack(100); }, 100);
    } else {
        if (isRecording && mediaRecorder) { mediaRecorder.stop(); isRecording = false; document.getElementById('key-hash').classList.remove('recording-active'); }
        if (cmdTimer) { clearTimeout(cmdTimer); cmdTimer = null; }
        isReviewing = false; if(f) f.classList.remove('up'); 
        if(unit) unit.classList.remove('handset-up'); 
        triggerRecoil('heavy'); updateLCD("LIFT RECEIVER", "LEVANTE EL RECEPTOR", " ");
        audio.pause(); audio.src = ""; isDirectoryOpen = false; inputString = "";
    }
}

function press(key) {
    if (!isOffHook || stateChangeLock) return; 
    triggerRecoil('micro'); playDialTone(key);
    
    if (!isLanguageSelected) {
        if (key === '1') { currentLang = 'en'; isLanguageSelected = true; playTrack(101); }
        else if (key === '2') { currentLang = 'es'; isLanguageSelected = true; playTrack(102); }
        return;
    }
    
    if (isReviewing) {
        initAudioEngine(); 
        if (key === '1') { 
            audio.pause(); 
            audio.src = URL.createObjectURL(recordedBlob); 
            audio.load(); 
            audio.play().catch(() => {}); 
            const es = (currentLang === 'es');
updateLCD(es ? "1:OIR #:ENVIAR" : "1:LISTEN #:SEND", es ? "*:BORRAR" : "*:DISCARD", es ? "● REPRODUCIENDO..." : "● PLAYING...");
 
        }
        else if (key === '#') { isReviewing = false; uploadToDrive(recordedBlob); }
        else if (key === '*') { isReviewing = false; recordedBlob = null; playTrack(0); }
        return;
    }
    
    if (isRecording) { 
        if (key === '#') { 
            stateChangeLock = true; 
            isRecording = false; 
            audio.pause(); 
            mediaRecorder.stop(); 
        } 
        return; 
    }
    
    if (cmdTimer) { clearTimeout(cmdTimer); cmdTimer = null; }
    
    if (isDirectoryOpen) {
        if (key === '2') { directoryIndex = (directoryIndex > 1) ? directoryIndex - 1 : 48; showDirectoryEntry(); }
        else if (key === '8') { directoryIndex = (directoryIndex < 48) ? directoryIndex + 1 : 1; showDirectoryEntry(); }
        else if (key === '#') { playTrack(directoryIndex); isDirectoryOpen = false; }
        else if (key === '*') { isDirectoryOpen = false; playTrack(0); }
        return;
    }
    if (key === '#') { 
        if (inputString === "402") { audio.pause(); startRecording(); } 
        else if (inputString === "00") { isDirectoryOpen = true; directoryIndex = 1; showDirectoryEntry(); } 
        else { 
            const d = parseInt(inputString); 
            if (directory[d]) playTrack(d); 
            else { updateLCD(ui[currentLang].inv, inputString, " "); setTimeout(refreshDisplay, 1500); } 
        } 
        inputString = ""; 
    } 
    else if (key === '*') { inputString = ""; playTrack(0); } 
    else { 
        inputString += key; updateLCD("DIALING...", inputString, "PRESS # TO CALL"); 
        if (inputString.length === 1 && (key === '4' || key === '5' || key === '6')) { 
            cmdTimer = setTimeout(() => { if (inputString === key) { if (key === '5') playRandom(); else if (key === '4') playTrack(currentTrackNum > 1 && currentTrackNum < 100 ? currentTrackNum - 1 : 48); else if (key === '6') playTrack(currentTrackNum < 48 ? currentTrackNum + 1 : 1); inputString = ""; } }, 1000); 
        } 
    }
}

function showDirectoryEntry() { const e = directory[directoryIndex]; updateLCD(`${directoryIndex.toString().padStart(2,'0')} ${e.artist}`, e.title, ui[currentLang].dn); }

function playRandom() { 
    let r; 
    do { r = Math.floor(Math.random() * 48) + 1; } while (directory[r] === undefined); 
    playTrack(r); 
}

function playTrack(num) {
    currentTrackNum = num; audio.pause(); if (audioCtx) gainNode.gain.setValueAtTime(num === 4 ? 7.0 : 1.0, audioCtx.currentTime); clickAudio.src = baseUrl + "0099.mp3"; clickAudio.play().catch(() => {}); refreshDisplay(); setTimeout(() => { 
        let actualFileNum = num;
        if (num >= 1 && num <= 48) {
            actualFileNum = num + 1; 
        }
        
        const filename = actualFileNum.toString().padStart(4, '0') + ".mp3";
        audio.src = baseUrl + filename; 
        audio.load(); 
        audio.play().then(() => { 
            // Ensures system voice instruction clips (100, 101, 102, 103, 104) don't overwrite the main dialing display UI
            if (num !== 0 && num < 100) refreshDisplay(); 
        }).catch(e => console.log("Local path stream caught:", e)); 
    }, 400); 
}

function cycleVolume() { triggerRecoil('micro'); volIndex = (volIndex + 1) % volLevels.length; audio.volume = volLevels[volIndex]; playVolumeChirp(volIndex); updateLCD("VOLUME LEVEL", "I".repeat(volIndex + 1), " "); setTimeout(() => { if (isOffHook) refreshDisplay(); }, 1500); }
