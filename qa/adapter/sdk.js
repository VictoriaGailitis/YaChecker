// TEST ONLY. This file is served by the test stand and is not part of the ZIP.
(() => {
  const emit = name => console.info('[fixture-adapter]', name);
  window.YaGames = {
    async init() {
      emit('init');
      await Promise.resolve();
      const player={
        async setData(data){localStorage.setItem('fixture.player',JSON.stringify(data))},
        async getData(){return JSON.parse(localStorage.getItem('fixture.player')||'{}')}
      };
      const api = {
        environment:{i18n:{lang:'ru'}},
        async getPlayer(){return player},
        features:{LoadingAPI:{ready(){emit('ready')}},GameplayAPI:{start(){emit('start')},stop(){emit('stop')}}},
        adv:{showFullscreenAdv({callbacks}){
          callbacks.onOpen?.();
          setTimeout(()=>callbacks.onClose?.(true),120);
        }}
      };
      emit('resolved');
      return api;
    }
  };
  emit('loaded');
})();
