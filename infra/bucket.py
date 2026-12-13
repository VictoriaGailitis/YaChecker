import os
import time
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'.cache/temporal/packages'))
import boto3
from botocore.config import Config
from botocore.exceptions import EndpointConnectionError
endpoint=os.environ['GAMECHECK_S3']
if endpoint!='http://127.0.0.1:59000':
    raise RuntimeError('Expected local lab endpoint')
client=boto3.client('s3',endpoint_url=endpoint,config=Config(retries={'max_attempts':1}))
for attempt in range(15):
    try:
        names={b['Name'] for b in client.list_buckets()['Buckets']}
        if 'gamecheck' not in names:
            client.create_bucket(Bucket='gamecheck')
        break
    except EndpointConnectionError:
        if attempt==14:
            raise
        time.sleep(1)
