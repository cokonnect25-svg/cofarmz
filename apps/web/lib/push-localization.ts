type NotificationLanguage = 'en' | 'hi' | 'te' | 'ta' | 'kn' | 'mr' | 'gu' | 'pa' | 'bn' | 'ml' | 'ur';
type PushText = { title: string; body: string; data?: Record<string, any> };
type LocaleCopy = {
  followTitle: string; followBody: (name: string) => string;
  bookingTitle: string; bookingBody: (name: string, item: string) => string;
  bookingUpdateTitle: (status: string) => string; bookingUpdateBody: (item: string, status: string) => string;
  messageTitle: (name: string) => string; cropTitle: (name: string) => string;
  equipmentTitle: (name: string) => string; postTitle: (name: string) => string;
  reelTitle: (name: string) => string; reelBody: string;
  groupTitle: string; groupBody: string; roleApproved: (role: string) => string; roleRejected: string;
  genericTitle: string; genericBody: string; social: Record<string, string>;
};

const copy: Record<Exclude<NotificationLanguage, 'en'>, LocaleCopy> = {
  hi: {
    followTitle: 'नया फ़ॉलो अनुरोध', followBody: n => `${n} आपको फ़ॉलो करना चाहते हैं`,
    bookingTitle: 'नई बुकिंग का अनुरोध', bookingBody: (n, i) => `${n} ${i} बुक करना चाहते हैं`,
    bookingUpdateTitle: s => `बुकिंग ${s}`, bookingUpdateBody: (i, s) => `${i} के लिए आपकी बुकिंग ${s} है`,
    messageTitle: n => `${n} का नया संदेश`, cropTitle: n => `${n} की नई फ़सल`, equipmentTitle: n => `${n} का नया उपकरण`, postTitle: n => `${n} की नई पोस्ट`,
    reelTitle: n => `${n} की नई रील`, reelBody: 'उनकी नई रील देखें',
    groupTitle: 'CoFarmz समूह अपडेट', groupBody: 'आपके समूह में नया अपडेट है', roleApproved: r => `आपकी प्रोफ़ाइल अब ${r} है`, roleRejected: 'आपका भूमिका परिवर्तन अनुरोध अस्वीकार कर दिया गया।',
    genericTitle: 'CoFarmz सूचना', genericBody: 'आपको एक नई सूचना मिली है',
    social: { like: 'ने आपकी पोस्ट पसंद की', comment: 'ने टिप्पणी की', reply: 'ने जवाब दिया', mention: 'ने आपको टैग किया', commentLike: 'ने आपकी टिप्पणी पसंद की' },
  },
  te: {
    followTitle: 'కొత్త ఫాలో అభ్యర్థన', followBody: n => `${n} మిమ్మల్ని ఫాలో అవ్వాలనుకుంటున్నారు`,
    bookingTitle: 'కొత్త బుకింగ్ అభ్యర్థన', bookingBody: (n, i) => `${n} ${i} బుక్ చేయాలనుకుంటున్నారు`,
    bookingUpdateTitle: s => `బుకింగ్ ${s}`, bookingUpdateBody: (i, s) => `${i} కోసం మీ బుకింగ్ ${s}`,
    messageTitle: n => `${n} నుంచి కొత్త సందేశం`, cropTitle: n => `${n} కొత్త పంట`, equipmentTitle: n => `${n} కొత్త పరికరం`, postTitle: n => `${n} కొత్త పోస్ట్`,
    reelTitle: n => `${n} కొత్త రీల్`, reelBody: 'వారి తాజా రీల్ చూడండి',
    groupTitle: 'CoFarmz గ్రూప్ అప్‌డేట్', groupBody: 'మీ గ్రూప్‌లో కొత్త అప్‌డేట్ ఉంది', roleApproved: r => `మీ ప్రొఫైల్ ఇప్పుడు ${r}`, roleRejected: 'మీ పాత్ర మార్పు అభ్యర్థన తిరస్కరించబడింది.',
    genericTitle: 'CoFarmz నోటిఫికేషన్', genericBody: 'మీకు కొత్త నోటిఫికేషన్ ఉంది',
    social: { like: 'మీ పోస్ట్‌ను ఇష్టపడ్డారు', comment: 'వ్యాఖ్యానించారు', reply: 'ప్రత్యుత్తరం ఇచ్చారు', mention: 'మిమ్మల్ని ప్రస్తావించారు', commentLike: 'మీ వ్యాఖ్యను ఇష్టపడ్డారు' },
  },
  ta: {
    followTitle: 'புதிய பின்தொடர்வு கோரிக்கை', followBody: n => `${n} உங்களைப் பின்தொடர விரும்புகிறார்`,
    bookingTitle: 'புதிய முன்பதிவு கோரிக்கை', bookingBody: (n, i) => `${n} ${i} முன்பதிவு செய்ய விரும்புகிறார்`,
    bookingUpdateTitle: s => `முன்பதிவு ${s}`, bookingUpdateBody: (i, s) => `${i}க்கான உங்கள் முன்பதிவு ${s}`,
    messageTitle: n => `${n} அனுப்பிய புதிய செய்தி`, cropTitle: n => `${n} புதிய பயிர்`, equipmentTitle: n => `${n} புதிய உபகரணம்`, postTitle: n => `${n} புதிய பதிவு`,
    reelTitle: n => `${n} புதிய ரீல்`, reelBody: 'அவர்களின் புதிய ரீலைப் பாருங்கள்',
    groupTitle: 'CoFarmz குழு புதுப்பிப்பு', groupBody: 'உங்கள் குழுவில் புதிய புதுப்பிப்பு உள்ளது', roleApproved: r => `உங்கள் சுயவிவரம் இப்போது ${r}`, roleRejected: 'உங்கள் பங்கு மாற்றக் கோரிக்கை நிராகரிக்கப்பட்டது.',
    genericTitle: 'CoFarmz அறிவிப்பு', genericBody: 'உங்களுக்கு புதிய அறிவிப்பு உள்ளது',
    social: { like: 'உங்கள் பதிவை விரும்பினார்', comment: 'கருத்துத் தெரிவித்தார்', reply: 'பதிலளித்தார்', mention: 'உங்களைக் குறிப்பிட்டார்', commentLike: 'உங்கள் கருத்தை விரும்பினார்' },
  },
  kn: {
    followTitle: 'ಹೊಸ ಫಾಲೋ ವಿನಂತಿ', followBody: n => `${n} ನಿಮ್ಮನ್ನು ಫಾಲೋ ಮಾಡಲು ಬಯಸುತ್ತಾರೆ`,
    bookingTitle: 'ಹೊಸ ಬುಕಿಂಗ್ ವಿನಂತಿ', bookingBody: (n, i) => `${n} ${i} ಬುಕ್ ಮಾಡಲು ಬಯಸುತ್ತಾರೆ`,
    bookingUpdateTitle: s => `ಬುಕಿಂಗ್ ${s}`, bookingUpdateBody: (i, s) => `${i} ಗಾಗಿ ನಿಮ್ಮ ಬುಕಿಂಗ್ ${s}`,
    messageTitle: n => `${n} ಅವರ ಹೊಸ ಸಂದೇಶ`, cropTitle: n => `${n} ಅವರ ಹೊಸ ಬೆಳೆ`, equipmentTitle: n => `${n} ಅವರ ಹೊಸ ಉಪಕರಣ`, postTitle: n => `${n} ಅವರ ಹೊಸ ಪೋಸ್ಟ್`,
    reelTitle: n => `${n} ಅವರ ಹೊಸ ರೀಲ್`, reelBody: 'ಅವರ ಇತ್ತೀಚಿನ ರೀಲ್ ನೋಡಿ',
    groupTitle: 'CoFarmz ಗುಂಪಿನ ಅಪ್‌ಡೇಟ್', groupBody: 'ನಿಮ್ಮ ಗುಂಪಿನಲ್ಲಿ ಹೊಸ ಅಪ್‌ಡೇಟ್ ಇದೆ', roleApproved: r => `ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಈಗ ${r}`, roleRejected: 'ನಿಮ್ಮ ಪಾತ್ರ ಬದಲಾವಣೆ ವಿನಂತಿಯನ್ನು ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.',
    genericTitle: 'CoFarmz ಅಧಿಸೂಚನೆ', genericBody: 'ನಿಮಗೆ ಹೊಸ ಅಧಿಸೂಚನೆ ಇದೆ',
    social: { like: 'ನಿಮ್ಮ ಪೋಸ್ಟ್ ಅನ್ನು ಇಷ್ಟಪಟ್ಟಿದ್ದಾರೆ', comment: 'ಕಾಮೆಂಟ್ ಮಾಡಿದ್ದಾರೆ', reply: 'ಉತ್ತರಿಸಿದ್ದಾರೆ', mention: 'ನಿಮ್ಮನ್ನು ಉಲ್ಲೇಖಿಸಿದ್ದಾರೆ', commentLike: 'ನಿಮ್ಮ ಕಾಮೆಂಟ್ ಇಷ್ಟಪಟ್ಟಿದ್ದಾರೆ' },
  },
  mr: {
    followTitle: 'नवीन फॉलो विनंती', followBody: n => `${n} तुम्हाला फॉलो करू इच्छितात`,
    bookingTitle: 'नवीन बुकिंग विनंती', bookingBody: (n, i) => `${n} ${i} बुक करू इच्छितात`,
    bookingUpdateTitle: s => `बुकिंग ${s}`, bookingUpdateBody: (i, s) => `${i} साठी तुमची बुकिंग ${s}`,
    messageTitle: n => `${n} यांचा नवीन संदेश`, cropTitle: n => `${n} यांचे नवीन पीक`, equipmentTitle: n => `${n} यांचे नवीन उपकरण`, postTitle: n => `${n} यांची नवीन पोस्ट`,
    reelTitle: n => `${n} यांची नवीन रील`, reelBody: 'त्यांची नवीन रील पहा',
    groupTitle: 'CoFarmz गट अपडेट', groupBody: 'तुमच्या गटात नवीन अपडेट आहे', roleApproved: r => `तुमची प्रोफाइल आता ${r} आहे`, roleRejected: 'तुमची भूमिका बदलण्याची विनंती नाकारली.',
    genericTitle: 'CoFarmz सूचना', genericBody: 'तुमच्यासाठी नवीन सूचना आहे',
    social: { like: 'यांनी तुमची पोस्ट आवडली', comment: 'यांनी टिप्पणी केली', reply: 'यांनी उत्तर दिले', mention: 'यांनी तुमचा उल्लेख केला', commentLike: 'यांनी तुमची टिप्पणी आवडली' },
  },
  gu: {
    followTitle: 'નવી ફોલો વિનંતી', followBody: n => `${n} તમને ફોલો કરવા માંગે છે`,
    bookingTitle: 'નવી બુકિંગ વિનંતી', bookingBody: (n, i) => `${n} ${i} બુક કરવા માંગે છે`,
    bookingUpdateTitle: s => `બુકિંગ ${s}`, bookingUpdateBody: (i, s) => `${i} માટે તમારી બુકિંગ ${s}`,
    messageTitle: n => `${n}નો નવો સંદેશ`, cropTitle: n => `${n}નો નવો પાક`, equipmentTitle: n => `${n}નું નવું સાધન`, postTitle: n => `${n}ની નવી પોસ્ટ`,
    reelTitle: n => `${n}ની નવી રીલ`, reelBody: 'તેમની નવી રીલ જુઓ',
    groupTitle: 'CoFarmz ગ્રુપ અપડેટ', groupBody: 'તમારા ગ્રુપમાં નવું અપડેટ છે', roleApproved: r => `તમારી પ્રોફાઇલ હવે ${r} છે`, roleRejected: 'તમારી ભૂમિકા બદલવાની વિનંતી નકારાઈ.',
    genericTitle: 'CoFarmz સૂચના', genericBody: 'તમને નવી સૂચના મળી છે',
    social: { like: 'તમારી પોસ્ટ પસંદ કરી', comment: 'ટિપ્પણી કરી', reply: 'જવાબ આપ્યો', mention: 'તમારો ઉલ્લેખ કર્યો', commentLike: 'તમારી ટિપ્પણી પસંદ કરી' },
  },
  pa: {
    followTitle: 'ਨਵੀਂ ਫਾਲੋ ਬੇਨਤੀ', followBody: n => `${n} ਤੁਹਾਨੂੰ ਫਾਲੋ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹਨ`,
    bookingTitle: 'ਨਵੀਂ ਬੁਕਿੰਗ ਬੇਨਤੀ', bookingBody: (n, i) => `${n} ${i} ਬੁੱਕ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹਨ`,
    bookingUpdateTitle: s => `ਬੁਕਿੰਗ ${s}`, bookingUpdateBody: (i, s) => `${i} ਲਈ ਤੁਹਾਡੀ ਬੁਕਿੰਗ ${s}`,
    messageTitle: n => `${n} ਦਾ ਨਵਾਂ ਸੁਨੇਹਾ`, cropTitle: n => `${n} ਦੀ ਨਵੀਂ ਫ਼ਸਲ`, equipmentTitle: n => `${n} ਦਾ ਨਵਾਂ ਸਾਮਾਨ`, postTitle: n => `${n} ਦੀ ਨਵੀਂ ਪੋਸਟ`,
    reelTitle: n => `${n} ਦੀ ਨਵੀਂ ਰੀਲ`, reelBody: 'ਉਨ੍ਹਾਂ ਦੀ ਨਵੀਂ ਰੀਲ ਵੇਖੋ',
    groupTitle: 'CoFarmz ਗਰੁੱਪ ਅੱਪਡੇਟ', groupBody: 'ਤੁਹਾਡੇ ਗਰੁੱਪ ਵਿੱਚ ਨਵਾਂ ਅੱਪਡੇਟ ਹੈ', roleApproved: r => `ਤੁਹਾਡੀ ਪ੍ਰੋਫ਼ਾਈਲ ਹੁਣ ${r} ਹੈ`, roleRejected: 'ਤੁਹਾਡੀ ਭੂਮਿਕਾ ਬਦਲਣ ਦੀ ਬੇਨਤੀ ਰੱਦ ਹੋ ਗਈ।',
    genericTitle: 'CoFarmz ਸੂਚਨਾ', genericBody: 'ਤੁਹਾਡੇ ਲਈ ਨਵੀਂ ਸੂਚਨਾ ਹੈ',
    social: { like: 'ਨੇ ਤੁਹਾਡੀ ਪੋਸਟ ਪਸੰਦ ਕੀਤੀ', comment: 'ਨੇ ਟਿੱਪਣੀ ਕੀਤੀ', reply: 'ਨੇ ਜਵਾਬ ਦਿੱਤਾ', mention: 'ਨੇ ਤੁਹਾਡਾ ਜ਼ਿਕਰ ਕੀਤਾ', commentLike: 'ਨੇ ਤੁਹਾਡੀ ਟਿੱਪਣੀ ਪਸੰਦ ਕੀਤੀ' },
  },
  bn: {
    followTitle: 'নতুন ফলো অনুরোধ', followBody: n => `${n} আপনাকে ফলো করতে চান`,
    bookingTitle: 'নতুন বুকিং অনুরোধ', bookingBody: (n, i) => `${n} ${i} বুক করতে চান`,
    bookingUpdateTitle: s => `বুকিং ${s}`, bookingUpdateBody: (i, s) => `${i}-এর জন্য আপনার বুকিং ${s}`,
    messageTitle: n => `${n}-এর নতুন বার্তা`, cropTitle: n => `${n}-এর নতুন ফসল`, equipmentTitle: n => `${n}-এর নতুন সরঞ্জাম`, postTitle: n => `${n}-এর নতুন পোস্ট`,
    reelTitle: n => `${n}-এর নতুন রিল`, reelBody: 'তাঁর নতুন রিল দেখুন',
    groupTitle: 'CoFarmz গ্রুপ আপডেট', groupBody: 'আপনার গ্রুপে নতুন আপডেট আছে', roleApproved: r => `আপনার প্রোফাইল এখন ${r}`, roleRejected: 'আপনার ভূমিকা পরিবর্তনের অনুরোধ প্রত্যাখ্যান করা হয়েছে।',
    genericTitle: 'CoFarmz বিজ্ঞপ্তি', genericBody: 'আপনার জন্য একটি নতুন বিজ্ঞপ্তি আছে',
    social: { like: 'আপনার পোস্ট পছন্দ করেছেন', comment: 'মন্তব্য করেছেন', reply: 'উত্তর দিয়েছেন', mention: 'আপনাকে উল্লেখ করেছেন', commentLike: 'আপনার মন্তব্য পছন্দ করেছেন' },
  },
  ml: {
    followTitle: 'പുതിയ ഫോളോ അഭ്യർത്ഥന', followBody: n => `${n} നിങ്ങളെ ഫോളോ ചെയ്യാൻ ആഗ്രഹിക്കുന്നു`,
    bookingTitle: 'പുതിയ ബുക്കിംഗ് അഭ്യർത്ഥന', bookingBody: (n, i) => `${n} ${i} ബുക്ക് ചെയ്യാൻ ആഗ്രഹിക്കുന്നു`,
    bookingUpdateTitle: s => `ബുക്കിംഗ് ${s}`, bookingUpdateBody: (i, s) => `${i}-നുള്ള നിങ്ങളുടെ ബുക്കിംഗ് ${s}`,
    messageTitle: n => `${n}-ന്റെ പുതിയ സന്ദേശം`, cropTitle: n => `${n}-ന്റെ പുതിയ വിള`, equipmentTitle: n => `${n}-ന്റെ പുതിയ ഉപകരണം`, postTitle: n => `${n}-ന്റെ പുതിയ പോസ്റ്റ്`,
    reelTitle: n => `${n}-ന്റെ പുതിയ റീൽ`, reelBody: 'അവരുടെ പുതിയ റീൽ കാണൂ',
    groupTitle: 'CoFarmz ഗ്രൂപ്പ് അപ്ഡേറ്റ്', groupBody: 'നിങ്ങളുടെ ഗ്രൂപ്പിൽ പുതിയ അപ്ഡേറ്റ് ഉണ്ട്', roleApproved: r => `നിങ്ങളുടെ പ്രൊഫൈൽ ഇപ്പോൾ ${r}`, roleRejected: 'നിങ്ങളുടെ റോൾ മാറ്റാനുള്ള അഭ്യർത്ഥന നിരസിച്ചു.',
    genericTitle: 'CoFarmz അറിയിപ്പ്', genericBody: 'നിങ്ങൾക്ക് പുതിയ അറിയിപ്പുണ്ട്',
    social: { like: 'നിങ്ങളുടെ പോസ്റ്റ് ലൈക്ക് ചെയ്തു', comment: 'കമന്റ് ചെയ്തു', reply: 'മറുപടി നൽകി', mention: 'നിങ്ങളെ പരാമർശിച്ചു', commentLike: 'നിങ്ങളുടെ കമന്റ് ലൈക്ക് ചെയ്തു' },
  },
  ur: {
    followTitle: 'نئی فالو درخواست', followBody: n => `${n} آپ کو فالو کرنا چاہتے ہیں`,
    bookingTitle: 'نئی بکنگ کی درخواست', bookingBody: (n, i) => `${n} ${i} بک کرنا چاہتے ہیں`,
    bookingUpdateTitle: s => `بکنگ ${s}`, bookingUpdateBody: (i, s) => `${i} کے لیے آپ کی بکنگ ${s}`,
    messageTitle: n => `${n} کا نیا پیغام`, cropTitle: n => `${n} کی نئی فصل`, equipmentTitle: n => `${n} کا نیا سامان`, postTitle: n => `${n} کی نئی پوسٹ`,
    reelTitle: n => `${n} کی نئی ریل`, reelBody: 'ان کی نئی ریل دیکھیں',
    groupTitle: 'CoFarmz گروپ اپ ڈیٹ', groupBody: 'آپ کے گروپ میں نئی اپ ڈیٹ ہے', roleApproved: r => `آپ کی پروفائل اب ${r} ہے`, roleRejected: 'آپ کی کردار کی تبدیلی کی درخواست مسترد کر دی گئی۔',
    genericTitle: 'CoFarmz اطلاع', genericBody: 'آپ کے لیے نئی اطلاع ہے',
    social: { like: 'نے آپ کی پوسٹ پسند کی', comment: 'نے تبصرہ کیا', reply: 'نے جواب دیا', mention: 'نے آپ کا ذکر کیا', commentLike: 'نے آپ کا تبصرہ پسند کیا' },
  },
};

const supported = new Set<NotificationLanguage>(['en', 'hi', 'te', 'ta', 'kn', 'mr', 'gu', 'pa', 'bn', 'ml', 'ur']);

export function localizePushPayload<T extends PushText>(payload: T, requestedLanguage: string): T {
  const language = supported.has(requestedLanguage as NotificationLanguage) ? requestedLanguage as NotificationLanguage : 'en';
  if (language === 'en') return payload;
  const words = copy[language];
  const type = String(payload.data?.type || '');
  const title = payload.title || '';
  const body = payload.body || '';
  let localizedTitle = words.genericTitle;
  let localizedBody = words.genericBody;

  if (type === 'follow_request') {
    const name = body.replace(/\s+wants to follow you\.?$/i, '') || 'Someone';
    localizedTitle = words.followTitle; localizedBody = words.followBody(name);
  } else if (type === 'booking_new') {
    const [, name = 'A renter', item = 'your equipment'] = body.match(/^(.+?) wants to book (.+)$/i) || [];
    localizedTitle = words.bookingTitle; localizedBody = words.bookingBody(name, item);
  } else if (type === 'booking_update') {
    const item = body.match(/^Your booking for (.+?) was /i)?.[1] || 'equipment';
    const status = String(payload.data?.status || body.split(' was ').at(-1) || 'updated');
    localizedTitle = words.bookingUpdateTitle(status); localizedBody = words.bookingUpdateBody(item, status);
  } else if (type === 'message') {
    localizedTitle = words.messageTitle(title || 'CoFarmz'); localizedBody = body;
  } else if (type === 'followed_crop' || type === 'followed_equipment' || type === 'followed_post' || type === 'followed_reel') {
    const name = title.match(/^New .+ from (.+)$/i)?.[1] || 'CoFarmz';
    if (type === 'followed_crop') localizedTitle = words.cropTitle(name);
    if (type === 'followed_equipment') localizedTitle = words.equipmentTitle(name);
    if (type === 'followed_post') localizedTitle = words.postTitle(name);
    if (type === 'followed_reel') { localizedTitle = words.reelTitle(name); localizedBody = /^Check out their latest reel\.?$/i.test(body) ? words.reelBody : body; }
    if (type !== 'followed_reel') localizedBody = body;
  } else if (type === 'fpo_update') {
    localizedTitle = words.groupTitle; localizedBody = words.groupBody;
  } else if (type === 'role_change') {
    const status = String(payload.data?.status || '');
    if (status === 'approved') { localizedTitle = words.genericTitle; localizedBody = words.roleApproved(body.match(/now a (.+)\.?$/i)?.[1] || ''); }
    else { localizedTitle = words.genericTitle; localizedBody = words.roleRejected; }
  } else if (type.startsWith('reel_') || type.startsWith('post_')) {
    const actorAndAction = title.replace(/\s*[·•]\s*.*$/, '').trim() || title;
    const actionKey = type.endsWith('_comment_like') ? 'commentLike' : type.endsWith('_like') ? 'like' : type.endsWith('_reply') ? 'reply' : type.endsWith('_mention') ? 'mention' : 'comment';
    localizedTitle = `${actorAndAction} ${words.social[actionKey] || words.social.comment}`;
    localizedBody = body;
  } else {
    localizedTitle = words.genericTitle;
  }

  return { ...payload, title: localizedTitle, body: localizedBody };
}
