export class CircuitBreaker {

  constructor({
    name,
    failureThreshold = 3,
    resetTimeout = 60000,
    shouldCountFailure = () => true
  }) {

    this.name = name;
    this.failureThreshold = failureThreshold;
    this.resetTimeout = resetTimeout;
    this.shouldCountFailure = shouldCountFailure;

    this.state = "CLOSED";
    this.failureCount = 0;
    this.nextAttempt = 0;
    this.probeInProgress = false;

  }


  openCircuit() {

    this.state = "OPEN";

    this.nextAttempt =
      Date.now() + this.resetTimeout;

    console.warn(
      `[Circuit Breaker] ${this.name}: OPEN`
    );

  }


  closeCircuit() {

    const previousState = this.state;

    this.state = "CLOSED";
    this.failureCount = 0;
    this.nextAttempt = 0;

    if (previousState !== "CLOSED") {

      console.log(
        `[Circuit Breaker] ${this.name}: CLOSED`
      );

    }

  }


  rejectRequest() {

    const error = new Error(
      `${this.name} circuit is open`
    );

    error.code = "CIRCUIT_OPEN";

    throw error;

  }


  async execute(operation) {

    // Check whether requests are blocked

    if (this.state === "OPEN") {

      if (Date.now() < this.nextAttempt) {
  this.rejectRequest();
}

      this.state = "HALF_OPEN";

      console.log(
        `[Circuit Breaker] ${this.name}: HALF_OPEN`
      );

    }


    const isProbe = this.state === "HALF_OPEN";


    // Allow only one recovery request

    if (isProbe) {

      if (this.probeInProgress) {
        this.rejectRequest();
      }

      this.probeInProgress = true;

    }


    try {

      const result = await operation();

      this.closeCircuit();

      return result;

    } catch (error) {

      if (this.shouldCountFailure(error)) {

        this.failureCount++;

     console.warn(
  isProbe
    ? `[Circuit Breaker] ${this.name}: Recovery failed`
    : `[Circuit Breaker] ${this.name}: Failure ${this.failureCount}/${this.failureThreshold}`
);

        if (
          isProbe ||
          this.failureCount >= this.failureThreshold
        ) {

          this.openCircuit();

        }

      } else if (isProbe) {

        // Recovery could not be confirmed

        this.openCircuit();

      } else {

        // Non-service failures do not count

        this.failureCount = 0;

      }

      throw error;

    } finally {

      if (isProbe) {

        this.probeInProgress = false;

      }

    }

  }


  getStatus() {

    return {

      name: this.name,
      state: this.state,
      failureCount: this.failureCount,
      nextAttempt: this.nextAttempt

    };

  }

}