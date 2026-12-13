from datetime import timedelta
from temporalio import workflow
from temporalio.common import RetryPolicy


@workflow.defn
class GameBatch:
    @workflow.run
    async def run(self, ticket: str) -> dict:
        # Only opaque IDs and a small status enter Temporal's event history.
        return await workflow.execute_activity(
            "check_game", ticket,
            start_to_close_timeout=timedelta(minutes=11),
            schedule_to_close_timeout=timedelta(minutes=25),
            retry_policy=RetryPolicy(initial_interval=timedelta(seconds=1), maximum_attempts=2),
        )
