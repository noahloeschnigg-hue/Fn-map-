// Story arc "Akt I – Die sterbenden Lichter" (German). 5 chapters across the first nights, ending with the first
// boss (Der Nachtkönig, night 5). Pure data; interpreted by the missions system (see docs/systems/missions.md).
//
// Step types
//   talk        go to a character (marker) and press interact → lines
//   dialogue    lines play immediately
//   goto        reach a place (poi id | 'lair:<near poi>' | {x,z}) → optional lines
//   deliver     story delivery job {from, to, cargo, time, fragile?}; retried on failure
//   shards      collect N Sonnensplitter (counted from the step start)
//   checkpoints ride through places in order {points: [...]}
//   waitNight   until the next night starts (talking to Ettore offers to wait)
//   night       until the current/next night ends (survived)
//   rescue      at night: free a trapped citizen at a lair (rescue mission)
//   boss        defeat Der Nachtkönig (next boss night)

export const SPEAKERS = {
  ettore: { name: 'Ettore', title: 'Der Laternenanzünder', portrait: 'lamplighter', color: '#ffc46b' },
  anselm: { name: 'Pater Anselm', title: 'Pfarrer von San Lorenzo', portrait: 'priest', color: '#d9c8a0' },
  lucia: { name: 'Lucia', title: 'Tochter der Bäckerin', portrait: 'lucia', color: '#ff9a8a' },
  bruni: { name: 'Signora Bruni', title: 'Bäckerin', portrait: 'baker', color: '#f2d6a0' },
  kurier: { name: 'Du', title: 'Lichtkurier', portrait: 'player', color: '#9fd8ff' },
  stimme: { name: '???', title: 'Eine Stimme aus der Dunkelheit', portrait: 'shadow', color: '#a48cff' },
  ferro: { name: 'Meister Ferro', title: 'Schmied am Westtor', portrait: 'smith', color: '#ffb07a' },
};

const L = (who, text) => ({ who, text });

export const CHAPTERS = [
  {
    id: 'ch1', title: 'Kapitel 1', name: 'Das letzte Licht',
    intro: 'Vespera, im Sommer. Die Tage sind golden – doch die Nächte werden länger.',
    reward: { money: 250, xp: 300 },
    steps: [
      { type: 'talk', who: 'ettore', at: 'brunnen', text: 'Triff den Laternenanzünder am Sonnenbrunnen', lines: [
        L('ettore', 'Ah! Du musst der neue Kurier sein. Man sagt, du fährst schneller als der Wind über den Corso.'),
        L('ettore', 'Ich bin Ettore. Seit vierzig Jahren zünde ich die Laternen von Vespera an. Jeden Abend, ohne Ausnahme.'),
        L('ettore', 'Aber etwas stimmt nicht. Jede Nacht brennen sie schwächer… und aus den Gassen kriechen die Schatten.'),
        L('kurier', 'Schatten? Du meinst… echte Schatten?'),
        L('ettore', 'Echter, als dir lieb ist. Sie fürchten nur eines: Licht. Und unser Licht stirbt.'),
        L('ettore', 'Fangen wir klein an. Bring dieses Lampenöl zur Kirche San Lorenzo. Pater Anselm wartet schon.'),
      ] },
      { type: 'deliver', from: 'brunnen', to: 'kirche', cargo: 'oel', time: 75, text: 'Bring das Lampenöl zu Pater Anselm', lines: [
        L('anselm', 'Gesegnet seist du, Kurier. Das Öl reicht für die Kirchenlampen – zumindest für heute Nacht.'),
        L('anselm', 'Hat Ettore dir von den alten Glocken erzählt? Nein? Nun… alles zu seiner Zeit.'),
      ] },
      { type: 'talk', who: 'ettore', at: 'brunnen', text: 'Kehre zu Ettore zurück', lines: [
        L('ettore', 'Gut gemacht. Aber die Sonne sinkt bald, und wenn die Glocken läuten, kommen sie.'),
        L('ettore', 'Hier, nimm meine alte Laterne. Halte {beam} – ihr Strahl brennt die Schatten weg.'),
        L('ettore', 'Und mit {flare} wirfst du Fackeln. Sie halten die Biester eine Weile auf Abstand.'),
        L('ettore', 'Dein Lampenöl füllt sich an jeder brennenden Laterne wieder auf. Bleib im Licht, Kurier.'),
      ] },
      { type: 'waitNight', text: 'Bereite dich auf die Nacht vor', hint: 'Liefere Pakete oder sprich mit Ettore, um auf die Nacht zu warten.' },
      { type: 'night', text: 'Überlebe deine erste Nacht' },
      { type: 'talk', who: 'ettore', at: 'brunnen', text: 'Erzähl Ettore von der Nacht', lines: [
        L('ettore', 'Du lebst! Ich habe die ganze Nacht gebetet, dass du lebst.'),
        L('ettore', 'Die Stadt hat es auch überstanden – fast. Spürst du, wie kalt der Morgen ist? Das ist nicht normal.'),
        L('ettore', 'Ruh dich aus. Und dann komm zum Marktplatz. Ich muss dir etwas zeigen.'),
      ] },
    ],
  },
  {
    id: 'ch2', title: 'Kapitel 2', name: 'Splitter der Sonne',
    intro: 'Ein alter Glaube: Die Sonne lässt jeden Abend ein Stück ihres Lichts zurück.',
    reward: { money: 350, xp: 400 },
    steps: [
      { type: 'talk', who: 'ettore', at: 'markt', text: 'Triff Ettore auf dem Marktplatz', lines: [
        L('ettore', 'Siehst du das Glitzern zwischen den Pflastersteinen? Kaum jemand bemerkt es.'),
        L('ettore', 'Sonnensplitter. Wenn die Sonne untergeht, lässt sie Splitter ihres Lichts in der Stadt zurück.'),
        L('ettore', 'Dreißig gibt es, sagt man. Versteckt in Gassen, auf Plätzen, an den Brücken.'),
        L('ettore', 'Bring mir drei. Mit ihrem Licht kann ich die großen Laternen neu entfachen.'),
      ] },
      { type: 'shards', count: 3, text: 'Finde Sonnensplitter', hint: 'Sie leuchten golden – lausche auf ihr Summen.' },
      { type: 'talk', who: 'ettore', at: 'markt', text: 'Bring die Splitter zu Ettore', lines: [
        L('ettore', 'Spürst du die Wärme? Das ist das Licht von tausend Sommern.'),
        L('ettore', 'Aber hör zu: Heute Nacht werden sie es auf unsere Laternen abgesehen haben.'),
        L('ettore', 'Die Lampenfresser. Große, hungrige Dinger. Sie saugen das Licht aus den Laternen, bis sie erlöschen.'),
        L('ettore', 'Erlöschen zu viele, gehört die Stadt den Schatten. Verteidige sie, Kurier!'),
      ] },
      { type: 'night', text: 'Verteidige die Laternen in der zweiten Nacht' },
      { type: 'dialogue', lines: [
        L('ettore', 'Die Laternen brennen noch. Du hast sie gehalten!'),
        L('bruni', 'Ettore! Ettore, haben Sie meine Lucia gesehen? Sie ist gestern Abend nicht heimgekommen!'),
        L('ettore', '…Kurier. Komm zur Ponte Vecchio. Schnell.'),
      ] },
    ],
  },
  {
    id: 'ch3', title: 'Kapitel 3', name: 'Flüstern unter den Brücken',
    intro: 'Unter den Brücken ist es selbst mittags kalt.',
    reward: { money: 450, xp: 500 },
    steps: [
      { type: 'talk', who: 'ettore', at: 'ponteVecchio', text: 'Triff Ettore an der Ponte Vecchio', lines: [
        L('ettore', 'Tagsüber verkriechen sich die Schatten unter den Brücken. Dort ist es nie ganz hell.'),
        L('ettore', 'Gestern Nacht habe ich eine Stimme gehört. Sie kam von unten – vom Wasser.'),
        L('ettore', 'Sieh dich dort um. Aber sei vorsichtig.'),
      ] },
      { type: 'goto', at: 'lair:ponteVecchio', radius: 6, text: 'Untersuche das Versteck unter der Brücke', lines: [
        L('kurier', 'Niemand hier… nur Kälte. Und Kratzspuren auf den Steinen.'),
        L('stimme', '…Lichtträger… du kommst zu spät… sie gehört jetzt der Nacht…'),
        L('kurier', 'Wer ist da?! … Nichts. Die Spuren führen flussaufwärts.'),
      ] },
      { type: 'deliver', from: 'apotheke', to: 'baeckerei', cargo: 'medizin', time: 80, fragile: true,
        text: 'Bring Signora Bruni ihre Herzmedizin', lines: [
          L('bruni', 'Medizin? Von der Apotheke? Ach, Kind… mein Herz hält das kaum aus.'),
          L('bruni', 'Bitte. Bring mir meine Lucia zurück. Sie hat solche Angst im Dunkeln.'),
        ] },
      { type: 'rescue', name: 'Lucia', speaker: 'lucia', text: 'Rette Lucia aus den Schatten', lines: [
        L('lucia', 'Du… du bist gekommen! Sie haben mich in die Dunkelheit gezogen!'),
        L('lucia', 'Dort unten spricht jemand. Alle Schatten gehorchen ihm. Sie nennen ihn… den Nachtkönig.'),
      ] },
      { type: 'night', text: 'Überlebe bis zur Dämmerung' },
    ],
  },
  {
    id: 'ch4', title: 'Kapitel 4', name: 'Die Glocken von San Lorenzo',
    intro: 'Seit hundert Jahren schweigt die große Glocke.',
    reward: { money: 550, xp: 600 },
    steps: [
      { type: 'talk', who: 'anselm', at: 'kirche', text: 'Sprich mit Pater Anselm an der Kirche', lines: [
        L('anselm', 'Lucia ist wieder daheim. Gott sei Dank – und dir.'),
        L('anselm', 'Nun ist es Zeit für die Wahrheit: Die große Glocke wurde aus Sonnenbronze gegossen.'),
        L('anselm', 'Ihr Klang hielt die Lange Nacht hundert Jahre lang fern. Doch ihr Klöppel ist zerbrochen.'),
        L('anselm', 'Meister Ferro, der Schmied am Westtor, kann ihn neu gießen. Er braucht dafür Sonnenlicht.'),
      ] },
      { type: 'shards', count: 2, text: 'Finde Sonnensplitter für den Schmied' },
      { type: 'deliver', from: 'westtor', to: 'kirche', cargo: 'ersatzteile', time: 95, fragile: true, cargoName: 'Glockenklöppel',
        text: 'Bring den neuen Klöppel zur Kirche', intro: [
          L('ferro', 'Sonnensplitter! Bei meinem Amboss, das Metall singt ja schon im Feuer!'),
          L('ferro', 'Hier ist er – der neue Klöppel. Schwer und zerbrechlich wie Glas, solange er noch glüht. Fahr vorsichtig!'),
        ], lines: [
          L('anselm', 'Er ist perfekt. Hörst du? Die Glocke… sie singt wieder!'),
        ] },
      { type: 'talk', who: 'ettore', at: 'glockenturm', text: 'Triff Ettore am Glockenturm', lines: [
        L('ettore', 'Dieser Klang! Ich habe ihn nicht gehört, seit ich ein kleiner Junge war.'),
        L('ettore', 'Aber die Schatten hören ihn auch. Und sie werden wütend sein.'),
        L('ettore', 'Diese Nacht kommen mehr als je zuvor. Halte die Stadt, Kurier.'),
      ] },
      { type: 'night', text: 'Halte die Stadt bis zur Dämmerung' },
    ],
  },
  {
    id: 'ch5', title: 'Kapitel 5', name: 'Die Lange Nacht',
    intro: 'Alle hundert Jahre kommt eine Nacht, die nicht enden will.',
    reward: { money: 1000, xp: 1200 },
    steps: [
      { type: 'talk', who: 'ettore', at: 'brunnen', text: 'Sprich mit Ettore am Sonnenbrunnen', lines: [
        L('ettore', 'Heute Nacht ist die Lange Nacht. Er kommt selbst – der Nachtkönig.'),
        L('ettore', 'Vier Wachfeuer schützen die Stadt: an den drei Toren und hier am Brunnen.'),
        L('ettore', 'Fahr zu jedem und entzünde es mit deiner Laterne. Ich bereite alles Weitere vor.'),
      ] },
      { type: 'checkpoints', points: ['westtor', 'suedtor', 'osttor', 'brunnen'], text: 'Entzünde die Wachfeuer',
        names: ['Wachfeuer am Westtor', 'Wachfeuer am Südtor', 'Wachfeuer am Osttor', 'Wachfeuer am Brunnen'], lines: [
          L('ettore', 'Alle vier brennen! Jetzt rüste dich aus – Öl, Fackeln, was du kannst.'),
          L('ettore', 'Und wenn er kommt… zögere nicht. Licht ist alles, was wir haben.'),
        ] },
      { type: 'waitNight', text: 'Rüste dich für die Lange Nacht', hint: 'Verbessere deinen Roller und deine Ausrüstung.' },
      { type: 'boss', text: 'Besiege den Nachtkönig', lines: [
        L('stimme', 'Dieses Licht… es BRENNT… Das ist nicht das Ende, Lichtträger…'),
      ] },
      { type: 'night', text: 'Überlebe bis zum Morgengrauen', ifActive: true },
      { type: 'talk', who: 'ettore', at: 'brunnen', text: 'Kehre zu Ettore zurück', lines: [
        L('ettore', 'Sieh nur, die Sonne! Und die Laternen – sie brennen heller als je zuvor!'),
        L('ettore', 'Du hast den Nachtkönig vertrieben. Vespera wird dir das nie vergessen.'),
        L('ettore', '…Aber hörst du das? Hinter den Hügeln. Ein Flüstern.'),
        L('ettore', 'Der König war nur ein Diener. Etwas Älteres regt sich dort draußen. Ruh dich aus, Lichtkurier.'),
      ] },
    ],
  },
];
