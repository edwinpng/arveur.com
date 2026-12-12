// Finder page: picks German or English, reads the item code from https://arveur.com/f?<ID> and
// puts it into the email link.
// The check below must stay in step with check_char() / is_valid() in scripts/gen_ids.py.
(function () {
  var ADDRESS = 'found@arveur.com';
  var ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford Base32
  var N = ALPHABET.length;

  // Language: German if that is the visitor's first preferred language, English for everyone else.
  // Runs straight away (this script sits in the head) so the page never shows the wrong language.
  var preferred = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  var german = /^de(-|$)/i.test(preferred);
  if (german) {
    document.documentElement.className = 'show-de';
    document.documentElement.lang = 'de';
    document.title = 'Etwas gefunden? · ARVEUR';
  }

  // Luhn mod N check character.
  function checkChar(payload) {
    var factor = 2, total = 0;
    for (var i = payload.length - 1; i >= 0; i--) {
      var addend = factor * ALPHABET.indexOf(payload.charAt(i));
      total += Math.floor(addend / N) + addend % N;
      factor = factor === 2 ? 1 : 2;
    }
    return ALPHABET.charAt((N - total % N) % N);
  }

  function isValid(code) {
    // The pattern rejects anything outside the alphabet, so indexOf() above never sees -1.
    return /^[0-9A-HJKMNP-TV-Z]{7}$/.test(code) && checkChar(code.slice(0, 6)) === code.charAt(6);
  }

  document.addEventListener('DOMContentLoaded', function () {
    // Apps sometimes append their own parameters (?ID&utm_source=...), so only the first part counts.
    var id = location.search.slice(1).split(/[&=#]/)[0].toUpperCase();
    var valid = isValid(id);

    if (valid) {
      document.getElementById('code').textContent = id;
      document.getElementById('code-row').hidden = false;
    } else if (id) {
      document.getElementById('code-bad').hidden = false;
    }

    var subject = (german ? 'Fundsache' : 'Found item') + (valid ? ' ' + id : '');
    document.getElementById('mail').href = 'mailto:' + ADDRESS + '?subject=' + encodeURIComponent(subject);

    // Not every device has a mail app set up, so offer the address for copying as well.
    var copy = document.getElementById('copy');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      copy.hidden = false;
      copy.addEventListener('click', function () {
        navigator.clipboard.writeText(ADDRESS).then(function () {
          copy.textContent = german ? 'Kopiert' : 'Copied';
        });
      });
    }
  });
})();
