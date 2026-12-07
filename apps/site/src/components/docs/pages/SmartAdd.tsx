import { Code } from "../Code";
import { Defs, H2, H3, Lead, NextLinks, Note, Steps, StepTitle } from "../Prose";

/**
 * Written for a learner after a lesson, not for a developer. Every name and number here comes from
 * apps/web/src/client/components/smart-add.tsx, apps/web/src/server/routes/lessons.ts and
 * LESSON_READS_PER_DAY in packages/core; change this page when they change.
 */
export function SmartAdd() {
  return (
    <div className="doc-prose">
      <Lead>
        Smart add turns a lesson into cards. Give it photos of your notebook or a handout, a PDF,
        the text of your notes or a lesson chat, or a link to an article or a podcast episode. Lymi
        lists the terms it finds, sets aside the ones you already have, and you tick the ones to
        add. You don’t need an AI assistant for this.
      </Lead>

      <Note title="Smart add is in beta">
        It reads up to 5 lessons a day. A lesson it couldn’t read doesn’t count, and the count
        starts again at midnight. It works on the web and in the phone app.
      </Note>

      <H2>Before you start</H2>
      <ul>
        <li>
          Make a deck for the language you’re learning. Smart add adds cards to one of your decks.
        </li>
        <li>
          Turn on AI services. On the web, open <strong>Settings</strong> and turn on{" "}
          <strong>Use AI services</strong>. The phone app asks the first time you use Smart add.
        </li>
      </ul>

      <H2>Add a lesson</H2>
      <Steps>
        <div>
          <StepTitle>Open Smart add</StepTitle>
          <p>
            On the web, press <strong>+</strong> on Today or on a deck and choose{" "}
            <strong>Smart add</strong>. In the phone app, choose <strong>Smart add</strong> from the{" "}
            <strong>+</strong> menu in Library or in a deck. Open it from a deck and the cards go to
            that deck.
          </p>
        </div>
        <div>
          <StepTitle>Add the lesson</StepTitle>
          <p>You can mix these in one lesson:</p>
          <ul>
            <li>
              <strong>File</strong> for a PDF. On a computer you can also drop it on the window.
            </li>
            <li>
              <strong>Photos</strong> for pictures of pages, a whiteboard or your notebook.
            </li>
            <li>
              <strong>Text</strong> for pasted notes, a lesson chat or a transcript. Press{" "}
              <strong>Add text</strong> when you’re done.
            </li>
            <li>
              <strong>Camera</strong> on a phone, one page at a time.
            </li>
            <li>
              <strong>Link</strong> for an article on the web or an Apple Podcasts episode. Paste
              its address, starting with https://. A link is read on its own, so add it before
              anything else.
            </li>
          </ul>
          <p>
            Use <strong>Add more</strong> for the next page. When everything is in, press{" "}
            <strong>Find terms</strong>. Terms appear while Lymi reads.
          </p>
        </div>
        <div>
          <StepTitle>Answer a question, if Lymi asks one</StepTitle>
          <p>
            Most lessons go straight to the list. Sometimes Lymi asks a short question first, such
            as whether to keep only the words you marked. The usual answer is already chosen. To
            answer in your own words, type under <strong>Something else</strong>. Then press{" "}
            <strong>Show terms</strong>.
          </p>
        </div>
        <div>
          <StepTitle>Tick the terms you want</StepTitle>
          <p>
            Check the deck under <strong>Add to</strong>. If you opened Smart add from Today or
            Library, Lymi picks the deck that fits the lesson, and you can change it. Some terms
            carry a note:
          </p>
          <Defs
            items={[
              { term: "Handwritten", def: "Lymi read it from handwriting. Check the spelling." },
              {
                term: "May belong on another card",
                def: "Lymi left it unticked because it may not need a card of its own.",
              },
              {
                term: "Another form of",
                def: "A form of a word you already have, with the deck it is in.",
              },
            ]}
          />
          <p>
            Terms you already have are listed under <strong>Already in your decks</strong>. Lymi
            doesn’t add them again.
          </p>
        </div>
        <div>
          <StepTitle>Add the cards</StepTitle>
          <p>
            Press <strong>Add</strong>. The button counts the cards you ticked. Lymi then writes
            each card’s example and pronunciation.
          </p>
        </div>
      </Steps>

      <H2>What Lymi keeps from the lesson</H2>
      <p>
        Lymi copies each word as the lesson writes it, with every accent and letter. A handwritten
        correction replaces the printed word it corrects. Lymi looks first for the words the lesson
        marks, such as bold, highlighted, underlined, circled or glossed words, then for the words
        it lists or explains. It skips headings, page numbers and exercise instructions. When the
        lesson gives a translation, the card uses it.
      </p>

      <H2>Reading an article</H2>
      <p>
        From a link, Lymi reads the article’s text and lists the words worth learning, each with the
        sentence it came from. Each card you add keeps that sentence as its example, word for word,
        and the article’s address as its source. On the card, the source opens the article. Lymi
        then writes the meaning, the pronunciation and a translation of the sentence.
      </p>
      <p>
        An article of up to 15,000 words counts as one of the day’s lessons. A longer one counts as
        one for every 15,000 words, and Lymi tells you how many before it reads.
      </p>
      <p>Some links Lymi doesn’t read:</p>
      <ul>
        <li>
          A site that asks apps not to read it, in its robots.txt or with a{" "}
          <code>tdm-reservation</code> header. Lymi says so; copy the text and paste it instead.
        </li>
        <li>
          YouTube, which doesn’t let apps read a video’s captions. Lymi shows the video’s title and
          offers to take the transcript instead, as below.
        </li>
        <li>
          A podcast episode without a published transcript, as below. Lymi says so and adds nothing.
        </li>
        <li>Netflix, Disney+ and Spotify, which don’t let apps read what they play.</li>
        <li>Anything that isn’t a public web page, such as a link to your own network.</li>
      </ul>

      <H2 id="video">Reading a video’s transcript</H2>
      <p>
        On a computer, add the YouTube link, press <strong>Find terms</strong>, then{" "}
        <strong>Paste the transcript</strong>. On YouTube, open the video’s description, choose{" "}
        <strong>Show transcript</strong>, select the whole transcript with its times, copy it and
        paste it into Smart add. Each term on the list shows when it is said, and each card you add
        keeps its sentence as the example and a link that opens the video at that moment.
      </p>
      <p>
        A transcript pasted as text with its times, without the link, reads the same way, without
        the link on the cards. Lymi reads nothing from YouTube except the video’s title.
      </p>

      <H2 id="podcast">Reading a podcast episode</H2>
      <p>
        In Apple Podcasts, share the episode to copy its link, then add the link to Smart add. Lymi
        finds the podcast’s feed through Apple and reads the transcript the podcast publishes for
        that episode. When the transcript has times, each term on the list shows when it is said,
        and each card’s source links to that moment, which the Apple Podcasts app opens at.
      </p>
      <p>
        Lymi doesn’t listen to the audio. Many podcasts publish transcripts, but not all: an episode
        without one isn’t read, and Lymi says so. A link to a whole show isn’t read either; share
        one of its episodes. An episode counts like an article, one lesson for every 15,000 words.
      </p>

      <H2 id="lymibot">LymiBot</H2>
      <p>
        LymiBot is how Lymi reads an article or a podcast episode a learner asked Smart add to read.
        It fetches that one page, or the episode’s feed and transcript, when the learner presses{" "}
        <strong>Find terms</strong>, and never follows links or crawls a site. It identifies itself
        as <code>LymiBot/1.0 (+https://lymi.app/docs/smart-add#lymibot)</code>.
      </p>
      <p>
        LymiBot reads robots.txt first and follows the rules for <code>LymiBot</code>, or for{" "}
        <code>*</code> when there are none for it. To keep it off your site, add:
      </p>
      <Code lang="text" label="robots.txt" code={"User-agent: LymiBot\nDisallow: /"} />
      <p>
        It also leaves alone any page that reserves text and data mining with a{" "}
        <code>tdm-reservation: 1</code> header or meta tag. Lymi doesn’t keep the page: only the
        sentences behind the cards the learner chooses, with a link back to the article. Questions
        go to <a href="mailto:hello@lymi.app">hello@lymi.app</a>.
      </p>

      <H2>Limits</H2>
      <ul>
        <li>Up to 10 files in one lesson, of which up to 3 can be PDFs, 20 MB of PDFs in all.</li>
        <li>Up to 100,000 characters of pasted text. Lymi leaves out anything after that.</li>
        <li>
          Articles and podcast transcripts up to 5 MB that load within 10 seconds, and up to 75,000
          words or 300,000 characters, the day’s 5 lessons. A podcast’s feed can be up to 20 MB.
        </li>
        <li>Up to 5 lessons a day while Smart add is in beta.</li>
      </ul>

      <H2>What it doesn’t do</H2>
      <ul>
        <li>
          It doesn’t connect to italki, Preply or any other site. Copy the lesson chat or notes, or
          take a photo.
        </li>
        <li>
          It doesn’t listen to audio or video. It reads a podcast episode only from the transcript
          the podcast publishes; for anything else, paste a transcript.
        </li>
        <li>It doesn’t follow the links in an article, only the page you paste.</li>
      </ul>

      <H2>Privacy</H2>
      <p>
        Lymi sends the photos, PDFs or text you add to Anthropic to read, with what it needs from
        your decks to spot duplicates. For a link, Lymi fetches the page itself, converts it to text
        with Cloudflare, then sends that text. For a podcast episode, Lymi asks Apple for the
        podcast’s feed, fetches the episode’s transcript and sends its text; it never fetches the
        audio. Lymi keeps the cards you choose, not the lesson files or the page. See the{" "}
        <a href="/privacy">privacy policy</a>.
      </p>

      <H2>If something goes wrong</H2>
      <H3>No new terms found</H3>
      <p>
        If every term is already in your decks, Lymi shows where they are and adds nothing. If it
        found nothing at all, try a clearer photo or paste the lesson text.
      </p>
      <H3>AI services are off for your account</H3>
      <p>
        Turn on <strong>Use AI services</strong> in Settings, then open Smart add again.
      </p>
      <H3>You’ve used today’s lessons</H3>
      <p>
        Lymi says when you can read the next lesson. Until then you can add cards yourself, or start
        with a ready deck from <a href="/explore">Explore</a>.
      </p>

      <NextLinks
        items={[
          {
            to: "/docs/getting-started",
            title: "Getting started",
            blurb: "Add cards by hand and review what is due.",
          },
          {
            to: "/docs/import-from-quizlet",
            title: "Import from Quizlet",
            blurb: "Bring a list of terms and definitions across as text.",
          },
          {
            to: "/docs/mcp",
            title: "Connect an assistant",
            blurb: "Let ChatGPT or Claude add cards from a chat.",
          },
        ]}
      />
    </div>
  );
}
