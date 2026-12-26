/*
 * Genre rows for the tests: a large vocabulary with names as file tags write them, as "name:tracks".
 */

// -- Type Imports --
import type { GenreRow } from "../../types";

const LIBRARY = `Rock:2841|Electronic:2210|Pop:1986|Hip-Hop:812|Jazz:774|Soundtrack:702|Alternative Rock:655|Indie Rock:641|Folk:588|Ambient:560|
Metal:534|Classical:512|Variété française:486|Chanson française:471|Soul:433|Indie Pop:420|House:402|Techno:388|Funk:371|Blues:352|
Punk:331|R&B:324|Reggae:301|Other:287|Country:262|Post-Rock:254|Trip-Hop:246|Drum & Bass:231|Disco:226|Synth-Pop:219|
Unknown:214|New Wave:203|Shoegaze:196|Hard Rock:188|Singer-Songwriter:181|Electro:176|Progressive Rock:171|Psychedelic Rock:164|IDM:152|Downtempo:149|
Hip Hop:146|Rap français:143|Alternative; Rock:138|World:131|Dream Pop:127|Post-Punk:124|Gospel:118|Bossa Nova:112|Black Metal:109|Death Metal:104|
Trance:101|Dubstep:98|Heavy Metal:96|Folk Rock:94|Garage Rock:91|Pop Rock:88|Grunge:86|Lo-Fi:84|Acoustic:81|Ska:78|
Bande originale:76|Rock & Roll:74|Latin:72|Afrobeat:70|Dub:67|Krautrock:64|Synthwave:62|Rap & Hip-Hop:58|Piano:56|Minimal Techno:54|
Deep House:52|Opera:51|Rap:49|RnB:47|Pop/Rock:46|Stoner Rock:44|Math Rock:43|Noise Rock:41|Emo:40|Celtic:39|
Doom Metal:38|Thrash Metal:37|Baroque:36|2004:35|Cabaret:34|City Pop:33|Industrial:32|Swing:31|Bebop:31|Musique du monde:30|
Hardcore:29|Drum and Bass:28|Americana:28|Bluegrass:27|Chillout:26|Alt-Country:26|Contemporary Classical:25|Neo-Soul:25|Glam Rock:24|Surf Rock:24|
hiphop:23|Folk, World, & Country:23|Zouk:22|Flamenco:22|Fado:21|Rock Alternative:21|Smooth Jazz:20|Jazz Fusion:20|Electronica:19|Dancehall:19|
Synthpop:18|Variete Francaise:18|Darkwave:18|Christmas:17|Noël:17|Nu Metal:16|Power Metal:16|Drone:15|Free Jazz:15|Lofi:15|
Slowcore:14|Britpop:14|Tango:14|Salsa:13|Cumbia:13|MPB:13|Electronic; Ambient:12|Motown:12|Northern Soul:12|Raï:12|
Trip Hop:11|Musique classique:11|Psychadelic Rock:11|Post Rock:11|Acid Jazz:11|Progressive Metal:10|Vocal Jazz:10|Big Band:10|Video Game Music:10|Samba:10|
Chanson Francaise:9|genre:9|Comptines:9|Spoken Word:9|Synth Pop:8|Skate Punk:8|Pop Punk:8|Melodic Death Metal:8|Hip-Hop/Rap:8|Musette:8|
Post Punk:7|Indie-Rock:7|Lounge:7|K-Pop:7|J-Pop:7|Misc:7|Trap:7|UK Garage:7|Jungle:6|Breakbeat:6|
Acid House:6|Rock and Roll:6|Yé-yé:6|Nu Jazz:6|Bossanova:5|Film Score:5|Sludge Metal:5|Symphonic Metal:5|1998:5|Jazz;Funk:5|
Italo Disco:5|Coldwave:5|Freak Folk:4|Grime:4|Ethereal Wave:4|Chamber Pop:4|Soul/Funk:4|Musiques de films:4|Variétés françaises:4|Hörspiel:4|
Electropop:4|R'n'B:3|Rock 'n' Roll:3|Shoe-gaze:3|Rap Français (FR):3|Dixieland:3|Klezmer:3|Balkan Brass:3|Cajun:3|New Age:3|
Vaporwave:2|Dungeon Synth:2|Blackgaze:2|Grebo:2|Mathcore:2|Crust Punk:2|Viking Metal:2|Pirate Metal:2|Skiffle:2|Rocksteady:2|
Mento:2|Ragtime:2|Boogie-Woogie:2|Gnawa:2|Mbalax:2|Highlife:2|Soukous:2|Coupé-décalé:2|Kizomba:2|Séga:2|
Maloya:2|Biguine:2|Fest-noz:2|Chants de marins:2|Slam:2|Poésie:2|Livre audio:2|Bruitages:2|Humour:2|Karaoké:2|
Field Recordings:2|Plunderphonics:2|Musique concrète:2|Spectralism:2|Serialism:2|Gregorian:2|Madrigal:2|Lieder:2|Operetta:2|Zarzuela:2|
Dream Folk:2|Neofolk:2|Dark Cabaret:2|Gypsy Jazz:2|Latin Jazz:2|Cool Jazz:2|Hard Bop:2|Soul Jazz:2|Spiritual Jazz:2|Ambient Techno:2|
Dub Techno:1|Tech House:1|Microhouse:1|Speedcore:1|Gabber:1|Hardstyle:1|Psytrance:1|Goa:1|Footwork:1|Juke:1|
Witch House:1|Seapunk:1|Hyperpop:1|Glitch:1|Chiptune:1|Bitpop:1|Nintendocore:1|Electroclash:1|Freestyle:1|Miami Bass:1|
Crunk:1|Horrorcore:1|Boom Bap:1|Cloud Rap:1|Phonk:1|Drill:1|Twee Pop:1|Jangle Pop:1|Power Pop:1|Sunshine Pop:1|
Bubblegum:1|Schlager:1|Tecktonik:1|Eurodance:1|Baggy:1|Post-Hardcore:1|Screamo:1|Grindcore:1|Funeral Doom:1|Space Rock:1|
Zeuhl:1|Canterbury Scene:1|Desert Blues:1|Delta Blues:1|Chicago Blues:1|Swamp Rock:1|Honky Tonk:1|Outlaw Country:1|Enka:1|Qawwali:1|
Gamelan:1|Tuvan Throat Singing:1|192 kbps:1|Track 01:1|Divers:1|(17):1|Rocck:1|Musique de chambre:1|Chanson à texte:1|Berceuses:1|
Acapella:0|Blues Rock:0|Chillwave:0|Easy Listening:0|Fusion:0|Gangsta Rap:0|Hardcore Punk:0|Jam Band:0|Kompa:0|Merengue:0|
Musical:0|Neoclassical:0|Oldies:0|Polka:0|Post-Metal:0|Quiet Storm:0|Riot Grrrl:0|Sans genre:0|Turntablism:0|Yacht Rock:0|Zydeco:0`;

/** Rows from "name:tracks" entries, ids from 1 in order. */
export function genreRows(...entries: string[]): GenreRow[] {
  return entries.map((entry, i) => {
    const at = entry.lastIndexOf(":");
    return { id: i + 1, name: entry.slice(0, at), track_count: Number(entry.slice(at + 1)) };
  });
}

export const LIBRARY_ROWS = genreRows(...LIBRARY.replace(/\n/g, "").split("|"));
